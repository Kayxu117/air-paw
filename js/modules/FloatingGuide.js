/**
 * 手势提示悬浮窗：可拖动、可折叠、位置与折叠状态记忆。
 *
 * 只负责“窗口行为”，不碰手势识别与舞台逻辑，所以把它从舞台 DOM 里抽出来
 * 之后，原有布局和视觉都不需要跟着改。
 *
 * 定位策略：
 *   - 首次进入由 CSS 的 left/bottom 决定，挂载后固化成 left/top；
 *   - 拖动期间只写 transform（走合成层，跟手不触发重排），松手时落定 left/top；
 *   - 任何时刻都保留 12px 安全边距，窗口缩小或折叠后会重新夹回视口内。
 */
const STORAGE_KEY = 'airpaw.guide';
const EDGE = 12;

export class FloatingGuide {
  constructor(element) {
    this.el = element;
    this.bar = element.querySelector('.gesture-float-bar');
    this.toggle = element.querySelector('.gesture-float-toggle');
    this.body = element.querySelector('.gesture-float-body');

    this.collapsed = false;
    this.dragging = false;
    this.pointerId = null;
    this.origin = { left: 0, top: 0 };
    this.start = { x: 0, y: 0 };
    this.size = { width: 0, height: 0 };
    this.offset = { x: 0, y: 0 };
    this.position = null;

    this.restore();
    this.bind();
    // 等一次布局，拿到真实尺寸后再固化位置，避免字体加载后溢出屏幕
    requestAnimationFrame(() => this.keepInView());
    addEventListener('resize', () => this.keepInView());
  }

  restore() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (error) { /* 存储损坏时用默认位置 */ }
    if (!saved) {
      // 手机首屏先收成小胶囊，避免挡住「开启摄像头」这个唯一主按钮
      if (innerWidth <= 760) this.setCollapsed(true, false);
      return;
    }
    this.setCollapsed(!!saved.collapsed, false);
    if (Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      this.place(saved.left, saved.top);
    }
  }

  persist() {
    if (!this.position) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        left: Math.round(this.position.left),
        top: Math.round(this.position.top),
        collapsed: this.collapsed,
      }));
    } catch (error) { /* 隐私模式下写不进去，不影响拖动本身 */ }
  }

  /** 落定位置：写 left/top，并夹在视口内 */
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

  /** 窗口尺寸或折叠状态变化后，把窗口重新夹回可视区域 */
  keepInView() {
    const rect = this.el.getBoundingClientRect();
    this.place(rect.left, rect.top);
  }

  setCollapsed(collapsed, shouldPersist = true) {
    this.collapsed = !!collapsed;
    this.el.classList.toggle('is-collapsed', this.collapsed);
    this.toggle.textContent = this.collapsed ? '+' : '−';
    this.toggle.setAttribute('aria-expanded', String(!this.collapsed));
    this.toggle.setAttribute('aria-label', this.collapsed ? '展开手势提示' : '折叠手势提示');
    if (shouldPersist) {
      this.keepInView();
      this.persist();
    }
  }

  bind() {
    this.toggle.addEventListener('click', event => {
      event.stopPropagation();
      this.setCollapsed(!this.collapsed);
    });

    this.bar.addEventListener('pointerdown', event => {
      // 折叠按钮与文字选择不触发拖动
      if (event.button !== 0 || event.target.closest('button')) return;
      this.startDrag(event);
    });
    this.bar.addEventListener('pointermove', event => { if (this.dragging) this.moveDrag(event); });
    this.bar.addEventListener('pointerup', event => this.endDrag(event));
    this.bar.addEventListener('pointercancel', event => this.endDrag(event));
    // 松手落在窗口外也能正常结束拖动
    this.bar.addEventListener('lostpointercapture', () => { if (this.dragging) this.endDrag(); });
  }

  startDrag(event) {
    const rect = this.el.getBoundingClientRect();
    // 先固化成 left/top，后续位移才能统一用一个坐标系计算
    this.place(rect.left, rect.top);
    this.origin = { left: this.position.left, top: this.position.top };
    this.size = { width: this.el.offsetWidth, height: this.el.offsetHeight };
    this.start = { x: event.clientX, y: event.clientY };
    this.offset = { x: 0, y: 0 };
    this.dragging = true;
    this.pointerId = event.pointerId;
    this.el.classList.add('is-dragging');
    this.bar.setPointerCapture?.(event.pointerId);
    // 拖拽期间禁止页面滚动：只锁触摸行为，不锁 overflow，避免滚动条消失导致布局跳动
    document.body.classList.add('is-dragging-guide');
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
    document.body.classList.remove('is-dragging-guide');
    // transform 归零、位置落定，避免和后续 left/top 叠加
    this.el.style.transform = '';
    this.place(this.origin.left + this.offset.x, this.origin.top + this.offset.y);
    this.persist();
  }
}
