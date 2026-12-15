/**
 * Custom Precision Magnetic Cursor
 * Dual-ring system with dynamic contextual labels & magnetic attraction
 */

class PrecisionCursor {
  constructor() {
    this.dot = document.querySelector('.cursor-dot');
    this.follower = document.querySelector('.cursor-follower');
    this.text = document.querySelector('.cursor-text');

    this.mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.pos = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.isHovering = false;
    this.isPill = false;

    if (!this.dot || !this.follower) return;

    this.init();
  }

  init() {
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;

      // Immediate position for center dot
      this.dot.style.transform = `translate(${this.mouse.x}px, ${this.mouse.y}px)`;
    });

    this.render();
    this.bindHoverElements();
  }

  render() {
    // Smooth lerp for outer follower ring
    const ease = 0.16;
    this.pos.x += (this.mouse.x - this.pos.x) * ease;
    this.pos.y += (this.mouse.y - this.pos.y) * ease;

    this.follower.style.transform = `translate(${this.pos.x}px, ${this.pos.y}px) translate(-50%, -50%)`;

    requestAnimationFrame(() => this.render());
  }

  setPill(label, variant) {
    if (!this.follower) return;
    this.isPill = true;
    this.follower.classList.add('has-pill');
    this.follower.classList.toggle('is-paper', variant === 'paper');
    if (this.text) {
      this.text.textContent = label;
    }
  }

  resetPill() {
    if (!this.follower) return;
    this.isPill = false;
    this.follower.classList.remove('has-pill', 'is-paper');
    if (this.text) {
      this.text.textContent = '';
    }
  }

  bindHoverElements() {
    // Magnetic targets and custom cursor text
    document.addEventListener('mouseover', (e) => {
      const target = e.target.closest('[data-cursor]');
      if (target) {
        const cursorType = target.getAttribute('data-cursor');
        this.setPill(cursorType);
      } else if (e.target.closest('button, a, .clickable')) {
        this.follower.style.transform = `translate(${this.pos.x}px, ${this.pos.y}px) translate(-50%, -50%) scale(1.4)`;
        this.follower.style.borderColor = 'rgba(255, 255, 255, 0.7)';
      }
    });

    document.addEventListener('mouseout', (e) => {
      const target = e.target.closest('[data-cursor]');
      if (target) {
        this.resetPill();
      } else if (e.target.closest('button, a, .clickable')) {
        this.follower.style.transform = `translate(${this.pos.x}px, ${this.pos.y}px) translate(-50%, -50%) scale(1)`;
        this.follower.style.borderColor = 'rgba(255, 255, 255, 0.35)';
      }
    });
  }
}

window.PrecisionCursor = PrecisionCursor;
