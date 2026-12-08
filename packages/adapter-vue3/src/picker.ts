import type { InspectionSelection, PickerOptions, PickerState } from '@zfs-boe-inspector/shared-types';
import { parseFieldDomId } from './fieldInspector';

const INSPECTOR_Z_INDEX = '2147483647';

interface FieldTarget {
  containers: HTMLElement[];
  idElement: HTMLElement;
  selection: Exclude<InspectionSelection, { kind: 'bill' }>;
}

function fieldContainer(element: HTMLElement): HTMLElement {
  return element.closest<HTMLElement>('.el-form-item')
    ?? element.closest<HTMLElement>('.bill-td')
    ?? element.closest<HTMLElement>('.bill-field')
    ?? element;
}

function targetFromIdElement(idElement: HTMLElement, root: ParentNode = document): FieldTarget | undefined {
  const selection = parseFieldDomId(idElement.id);
  if (!selection) return undefined;
  const matchingElements = Array.from(root.querySelectorAll<HTMLElement>(`#${CSS.escape(idElement.id)}`));
  const containers = [...new Set((matchingElements.length ? matchingElements : [idElement]).map(fieldContainer))];
  return { containers, idElement, selection: { kind: 'field', ...selection } };
}

function nearestFieldTarget(target: EventTarget | null, root: ParentNode = document): FieldTarget | undefined {
  let element = target instanceof Element ? target : undefined;
  while (element && element !== document.body) {
    if (element instanceof HTMLElement && element.id) {
      const matched = targetFromIdElement(element, root);
      if (matched) return matched;
    }
    element = element.parentElement ?? undefined;
  }
  const container = target instanceof Element
    ? target.closest<HTMLElement>('.el-form-item, .bill-td, .bill-field')
    : undefined;
  if (!container) return undefined;
  const idElement = Array.from(container.querySelectorAll<HTMLElement>('[id]'))
    .find(({ id }) => Boolean(parseFieldDomId(id)));
  return idElement ? targetFromIdElement(idElement, root) : undefined;
}

function combinedRect(elements: HTMLElement[]): DOMRect | undefined {
  const rects = elements.map((element) => element.getBoundingClientRect())
    .filter(({ width, height }) => width > 0 && height > 0);
  if (!rects.length) return undefined;
  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  return new DOMRect(left, top, right - left, bottom - top);
}

export class FieldPicker {
  private mode: 'field' | 'area' = 'field';
  private continuous = false;
  private targets: FieldTarget['selection'][] = [];
  private timeoutMs = 30_000;
  private root: Element | undefined;
  private areaCodes: string[] | undefined;
  private state: PickerState = { active: false };
  private highlighted: FieldTarget | undefined;
  private overlay: HTMLDivElement | undefined;
  private hint: HTMLDivElement | undefined;
  private cursorStyle: HTMLStyleElement | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;

  getState(): PickerState {
    return { ...this.state, ...(this.continuous ? { targets: this.targets.map((target) => ({ ...target })) } : {}) };
  }

  startSelection(mode: 'field' | 'area', root?: Element, areaCodes?: string[], options?: PickerOptions): PickerState {
    this.cancel();
    this.continuous = options?.continuous === true;
    this.mode = mode;
    this.root = root;
    this.areaCodes = areaCodes;
    return this.start();
  }

  private target(target: EventTarget | null): FieldTarget | undefined {
    if (!(target instanceof Element) || (this.root && !this.root.contains(target))) return undefined;
    if (this.mode === 'field') {
      const result = nearestFieldTarget(target, this.root ?? document);
      return result && (!this.areaCodes || this.areaCodes.includes(result.selection.areaCode)) ? result : undefined;
    }
    const element = target.closest<HTMLElement>('.bill-area[id]');
    if (!element || !element.id.endsWith('.billArea')) return undefined;
    const areaCode = element.id.slice(0, -9);
    if (this.areaCodes && !this.areaCodes.includes(areaCode)) return undefined;
    return { containers: [element], idElement: element, selection: { kind: 'area', areaCode } };
  }

  start(timeoutMs = 30_000): PickerState {
    this.cancel();
    this.targets = [];
    this.timeoutMs = timeoutMs;
    this.state = { active: true };
    this.createInspectorLayers();
    document.addEventListener('mousemove', this.handleMove, true);
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('keydown', this.handleKeydown, true);
    document.addEventListener('scroll', this.handleViewportChange, true);
    window.addEventListener('resize', this.handleViewportChange, true);
    this.resetTimeout();
    return this.getState();
  }

  cancel(): PickerState {
    if (this.state.active) this.finish();
    return this.getState();
  }

  private resetTimeout() {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = setTimeout(() => this.finish(undefined, this.continuous ? '页面选择已超时，已保留所选项' : '页面选择已超时'), this.timeoutMs);
  }

  private handleMove = (event: MouseEvent) => {
    const target = this.target(event.target);
    if (!target) {
      this.clearHighlight();
      this.state = { active: true };
      return;
    }
    if (target.idElement === this.highlighted?.idElement) return;
    this.highlighted = target;
    this.renderHighlight();
    this.state = { active: true, hoveredDomId: target.idElement.id };
  };

  private handleClick = (event: MouseEvent) => {
    const target = this.target(event.target);
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (this.continuous) {
      const key = (selection: FieldTarget['selection']) => selection.kind === 'field'
        ? `${selection.areaCode}.${selection.fieldCode}.${selection.rowIndex}` : selection.areaCode;
      if (!this.targets.some((selection) => key(selection) === key(target.selection))) this.targets.push(target.selection);
      this.state = { active: true, target: target.selection, hoveredDomId: target.idElement.id };
      if (this.hint) this.hint.textContent = `已选择 ${this.targets.length} 项 · 继续点击添加 · Esc 完成`;
      this.resetTimeout();
    } else this.finish(target.selection);
  };

  private handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.finish();
    }
  };

  private handleViewportChange = () => {
    if (this.highlighted) this.renderHighlight();
  };

  private renderHighlight() {
    if (!this.highlighted || !this.overlay) return;
    const rect = combinedRect(this.highlighted.containers);
    if (!rect) {
      this.clearHighlight();
      return;
    }
    Object.assign(this.overlay.style, {
      display: 'block',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  }

  private createInspectorLayers() {
    this.overlay = document.createElement('div');
    this.overlay.dataset.zfsBoeInspector = 'field-overlay';
    this.overlay.style.cssText = [
      'position:fixed',
      'display:none',
      'pointer-events:none',
      `z-index:${INSPECTOR_Z_INDEX}`,
      'box-sizing:border-box',
      'border:2px solid #18181b',
      'border-radius:8px',
      'background:rgba(24,24,27,.08)',
      'box-shadow:0 0 0 1px rgba(255,255,255,.75)',
      'transition:left 60ms linear,top 60ms linear,width 60ms linear,height 60ms linear',
    ].join(';');

    this.hint = document.createElement('div');
    this.hint.dataset.zfsBoeInspector = 'field-hint';
    this.hint.textContent = `选择 BOE ${this.mode === 'area' ? '区域' : '字段'} · ${this.continuous ? '连续点击添加 · Esc 完成' : '点击确认 · Esc 取消'}`;
    this.hint.style.cssText = [
      'position:fixed',
      'top:12px',
      'left:50%',
      'transform:translateX(-50%)',
      'pointer-events:none',
      `z-index:${INSPECTOR_Z_INDEX}`,
      'padding:6px 12px',
      'border:1px solid #27272a',
      'border-radius:8px',
      'background:#18181b',
      'box-shadow:0 4px 12px rgba(0,0,0,.18)',
      'color:#f4f4f5',
      'font:500 12px/1.2 "Inter",-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',
      'white-space:nowrap',
    ].join(';');

    this.cursorStyle = document.createElement('style');
    this.cursorStyle.textContent = '[data-zfs-boe-picker-active] * { cursor: crosshair !important; }';
    document.documentElement.dataset.zfsBoePickerActive = '';
    document.head.appendChild(this.cursorStyle);
    document.body.append(this.overlay, this.hint);
  }

  private finish(selection?: FieldTarget['selection'], error?: string) {
    document.removeEventListener('mousemove', this.handleMove, true);
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('keydown', this.handleKeydown, true);
    document.removeEventListener('scroll', this.handleViewportChange, true);
    window.removeEventListener('resize', this.handleViewportChange, true);
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined;
    this.destroyInspectorLayers();
    this.state = {
      active: false,
      ...(selection ? { target: selection } : {}),
      ...(selection?.kind === 'field' ? { selection } : {}),
      ...(error ? { error } : {}),
    };
  }

  private clearHighlight() {
    this.highlighted = undefined;
    if (this.overlay) this.overlay.style.display = 'none';
  }

  private destroyInspectorLayers() {
    this.clearHighlight();
    this.overlay?.remove();
    this.hint?.remove();
    this.cursorStyle?.remove();
    delete document.documentElement.dataset.zfsBoePickerActive;
    this.overlay = undefined;
    this.hint = undefined;
    this.cursorStyle = undefined;
  }
}
