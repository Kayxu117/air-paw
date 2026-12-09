/**
 * 帮助悬浮窗：由原手势提示窗改造而来。
 * 承载右上角「?」里的新手帮助内容，可拖动、可折叠、可切换大小。
 * 位置 / 折叠 / 大小 / 显隐均写入 localStorage，刷新后保持。
 *
 * 交互：
 *   - 按住标题栏拖动（松手落定 left/top，带 12px 安全边距）
 *   - 「− / +」折叠为胶囊或展开
 *   - 「⤢ / ⤡」在标准 / 放大两档之间切换相对大小
 *   - 「×」关闭；右上角「?」再次打开
 */
const STORAGE_KEY = 'airpaw.help-float';
const EDGE = 12;

export class HelpFloat {
  constructor(element) {
    this.el = element;
    this.bar = element.querySelector('.help-float-bar');
    this.toggleBtn = element.querySelector('.help-float-toggle');
    this.sizeBtn = element.querySelector('.help-float-size');
    this.closeBtn = element.querySelector('.help-float-close');
    this.body = element.querySelector('.help-float-body');

    this.collapsed = false;
    this.large = false;
    this.visible = false;
    this.dragging = false;
    this.pointerId = null;
    this.origin = { left: 0, top: 0 };
    this.start = { x: 0, y: 0 };
    this.size = { width: 0, height: 0 };
    this.offset = { x: 0, y: 0 };
    this.position = null;

    this.restore();
    this.bind();
    requestAnimationFrame(() => this.keepInView());
    addEventListener('resize', () => this.keepInView());
  }

  restore() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (error) { /* 存储损坏时用默认 */ }
    if (!saved) return;
    this.setCollapsed(!!saved.collapsed, false);
    this.setLarge(!!saved.large, false);
    if (Number.isFinite(saved.left) && Number.isFinite(saved.top)) this.place(saved.left, saved.top);
    this.setVisible(!!saved.visible, false);
  }

  persist() {
    if (!this.position) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        left: Math.round(this.position.left),
        top: Math.round(this.position.top),
        collapsed: this.collapsed,
        large: this.large,
        visible: this.visible,
      }));
    } catch (error) { /* 隐私模式忽略 */ }
  }

  place(left, top) {
    const maxLeft = Math.max(EDGE, innerWidth - this.el.offsetWidth - EDGE);
    const maxTop = Math.max(EDGE, innerHeight - this.el.offsetHeight - EDGE);
    this.position = {
      left: Math.min(maxLeft, Math.max(EDGE, left)),
      top: Math.min(maxTop, Math.max(EDGE, top)),
    };
    this.el.style.left = `${this.position.left}px`;
    this.el.style.top = `${this.position.top}px`;
    this.el.style.right = 'auto';
    this.el.style.bottom = 'auto';
  }

  keepInView() {
    if (!this.visible) return;
    const rect = this.el.getBoundingClientRect();
    this.place(rect.left, rect.top);
  }

  setVisible(visible, shouldPersist = true) {
    this.visible = !!visible;
    this.el.classList.toggle('is-visible', this.visible);
    this.el.setAttribute('aria-hidden', String(!this.visible));
    if (this.visible) requestAnimationFrame(() => this.keepInView());
    if (shouldPersist) this.persist();
  }

  toggle() { this.setVisible(!this.visible); return this.visible; }

  setCollapsed(collapsed, shouldPersist = true) {
    this.collapsed = !!collapsed;
    this.el.classList.toggle('is-collapsed', this.collapsed);
    this.toggleBtn.textContent = this.collapsed ? '+' : '−';
    this.toggleBtn.setAttribute('aria-expanded', String(!this.collapsed));
    this.toggleBtn.setAttribute('aria-label', this.collapsed ? '展开帮助' : '折叠帮助');
    if (shouldPersist) { this.keepInView(); this.persist(); }
  }

  setLarge(large, shouldPersist = true) {
    this.large = !!large;
    this.el.classList.toggle('is-large', this.large);
    this.sizeBtn.textContent = this.large ? '⤡' : '⤢';
    this.sizeBtn.setAttribute('aria-label', this.large ? '缩小帮助窗口' : '放大帮助窗口');
    this.sizeBtn.title = this.large ? '缩小' : '放大';
    if (shouldPersist) { this.keepInView(); this.persist(); }
  }

  bind() {
    this.toggleBtn.addEventListener('click', event => {
      event.stopPropagation();
      if (this.collapsed) this.setLarge(false, false); // 展开时回标准档，避免一开就铺满屏幕
      this.setCollapsed(!this.collapsed);
    });
    this.sizeBtn.addEventListener('click', event => {
      event.stopPropagation();
      if (this.collapsed) { this.setCollapsed(false, false); this.setLarge(true); }
      else this.setLarge(!this.large);
    });
    this.closeBtn.addEventListener('click', event => { event.stopPropagation(); this.setVisible(false); });

    this.bar.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button')) return;
      this.startDrag(event);
    });
    this.bar.addEventListener('pointermove', event => { if (this.dragging) this.moveDrag(event); });
    this.bar.addEventListener('pointerup', event => this.endDrag(event));
    this.bar.addEventListener('pointercancel', event => this.endDrag(event));
    this.bar.addEventListener('lostpointercapture', () => { if (this.dragging) this.endDrag(); });
  }

  startDrag(event) {
    const rect = this.el.getBoundingClientRect();
    this.place(rect.left, rect.top);
    this.origin = { left: this.position.left, top: this.position.top };
    this.size = { width: this.el.offsetWidth, height: this.el.offsetHeight };
    this.start = { x: event.clientX, y: event.clientY };
    this.offset = { x: 0, y: 0 };
    this.dragging = true;
    this.pointerId = event.pointerId;
    this.el.classList.add('is-dragging');
    this.bar.setPointerCapture?.(event.pointerId);
    document.body.classList.add('is-dragging-help');
    event.preventDefault();
  }

  moveDrag(event) {
    if (event.pointerId !== this.pointerId) return;
    const dx = event.clientX - this.start.x;
    const dy = event.clientY - this.start.y;
    const maxLeft = innerWidth - this.size.width - EDGE;
    const maxTop = innerHeight - this.size.height - EDGE;
    const left = Math.min(Math.max(EDGE, maxLeft), Math.max(EDGE, this.origin.left + dx));
    const top = Math.min(Math.max(EDGE, maxTop), Math.max(EDGE, this.origin.top + dy));
    this.offset = { x: left - this.origin.left, y: top - this.origin.top };
    this.el.style.transform = `translate3d(${this.offset.x}px,${this.offset.y}px,0)`;
  }

  endDrag(event) {
    if (!this.dragging) return;
    if (event?.pointerId !== undefined && event.pointerId !== this.pointerId) return;
    this.dragging = false;
    this.pointerId = null;
    this.el.classList.remove('is-dragging');
    document.body.classList.remove('is-dragging-help');
    this.el.style.transform = '';
    this.place(this.origin.left + this.offset.x, this.origin.top + this.offset.y);
    this.persist();
  }
}
