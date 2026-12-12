// 操作パネルの開閉とタブ切り替えを担当します。
class ControlsPanel {
  constructor() {
    this.carTab = document.getElementById('carTab');
    this.macroTab = document.getElementById('macroTab');
    this.carPage = document.getElementById('carPage');
    this.macroPage = document.getElementById('macroPage');
    this.toggle = document.getElementById('controlsToggle');
    this.panel = document.getElementById('controls');
    this.toggle.addEventListener('click', () => this.togglePanel());
    this.carTab.addEventListener('click', () => this.showPage('car'));
    this.macroTab.addEventListener('click', () => this.showPage('macro'));
  }
  togglePanel() {
    const visible = !this.panel.hidden;
    this.panel.hidden = visible;
    this.toggle.setAttribute('aria-expanded', String(!visible));
    this.toggle.textContent = visible ? '操作パネルを表示' : '操作パネルを隠す';
  }
  showPage(page) {
    const showCar = page === 'car';
    this.carPage.classList.toggle('active', showCar);
    this.macroPage.classList.toggle('active', !showCar);
    this.carTab.classList.toggle('active', showCar);
    this.macroTab.classList.toggle('active', !showCar);
    this.carTab.setAttribute('aria-selected', String(showCar));
    this.macroTab.setAttribute('aria-selected', String(!showCar));
  }
}
