export class InputManager {
  constructor() {
    this.keys = {};
    this.touch = { left: false, right: false, accel: false, brake: false, nitro: false };
    this._enabled = false;

    this._onKeyDown = (e) => { this.keys[e.code] = true; };
    this._onKeyUp = (e) => { this.keys[e.code] = false; };

    this._setupTouch();
  }

  enable() {
    if (this._enabled) return;
    this._enabled = true;
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  disable() {
    this._enabled = false;
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.keys = {};
    this.touch = { left: false, right: false, accel: false, brake: false, nitro: false };
  }

  _setupTouch() {
    const bind = (id, prop) => {
      const el = document.getElementById(id);
      if (!el) return;
      const start = (e) => { e.preventDefault(); this.touch[prop] = true; el.classList.add('pressed'); };
      const end = (e) => { e.preventDefault(); this.touch[prop] = false; el.classList.remove('pressed'); };
      el.addEventListener('touchstart', start, { passive: false });
      el.addEventListener('touchend', end, { passive: false });
      el.addEventListener('touchcancel', end, { passive: false });
      el.addEventListener('mousedown', start);
      el.addEventListener('mouseup', end);
      el.addEventListener('mouseleave', end);
    };
    // Defer to after DOM ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        bind('touch-left-btn', 'left');
        bind('touch-right-btn', 'right');
        bind('touch-accel-btn', 'accel');
        bind('touch-brake-btn', 'brake');
        bind('touch-nitro-btn', 'nitro');
      });
    } else {
      bind('touch-left-btn', 'left');
      bind('touch-right-btn', 'right');
      bind('touch-accel-btn', 'accel');
      bind('touch-brake-btn', 'brake');
      bind('touch-nitro-btn', 'nitro');
    }
  }

  getInput() {
    let steer = 0;
    let accel = false;
    let brake = false;

    // Keyboard
    if (this.keys['ArrowLeft'] || this.keys['KeyA']) steer += 1;
    if (this.keys['ArrowRight'] || this.keys['KeyD']) steer -= 1;
    if (this.keys['ArrowUp'] || this.keys['KeyW']) accel = true;
    if (this.keys['ArrowDown'] || this.keys['KeyS']) brake = true;

    // Touch
    if (this.touch.left) steer += 1;
    if (this.touch.right) steer -= 1;
    if (this.touch.accel) accel = true;
    if (this.touch.brake) brake = true;

    return { steer, accel, brake };
  }

  isPausePressed() {
    return this.keys['Escape'];
  }
}
