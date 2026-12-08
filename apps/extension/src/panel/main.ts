import { createApp } from 'vue';
import './styles/tokens.css';
import './styles/layout.css';
import './styles.css';
import App from './App.vue';
import { initTheme } from './theme';

initTheme();
createApp(App).mount('#app');
