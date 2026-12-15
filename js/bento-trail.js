/**
 * "Avec Anni" Style Interactive Cursor Trail
 * Spawns cascading portfolio work cards on mouse movement within the Featured Work tile
 */

class BentoWorkTrail {
  constructor(containerSelector, options = {}) {
    this.container = document.querySelector(containerSelector);
    if (!this.container) return;

    this.trailArea = this.container.querySelector('.trail-canvas-area') || this.container;
    this.projects = window.portfolioProjects || [];
    this.currentIndex = 0;

    this.lastSpawn = { x: 0, y: 0 };
    this.spawnThreshold = options.threshold || 45; // Smooth distance before spawning
    this.maxCards = options.maxCards || 18;
    this.activeCards = [];
    this.isInside = false;
    this.hasMoved = false;

    this.init();
  }

  init() {
    this.renderInitialRestingCards();

    this.container.addEventListener('mouseenter', (e) => {
      this.isInside = true;
      const rect = this.container.getBoundingClientRect();
      this.lastSpawn.x = e.clientX - rect.left;
      this.lastSpawn.y = e.clientY - rect.top;
      this.spawnCard(this.lastSpawn.x, this.lastSpawn.y);
    });

    this.container.addEventListener('mousemove', (e) => {
      if (!this.isInside) return;

      // Remove resting preview cards once user starts interacting
      if (!this.hasMoved) {
        this.hasMoved = true;
        this.clearInitialCards();
      }

      const rect = this.container.getBoundingClientRect();
      const currentX = e.clientX - rect.left;
      const currentY = e.clientY - rect.top;

      const dist = Math.hypot(currentX - this.lastSpawn.x, currentY - this.lastSpawn.y);

      if (dist >= this.spawnThreshold) {
        this.spawnCard(currentX, currentY);
        this.lastSpawn.x = currentX;
        this.lastSpawn.y = currentY;
      }
    });

    this.container.addEventListener('mouseleave', () => {
      this.isInside = false;
      this.fadeAllCards();
    });

    // Clicking anywhere in the featured tile or button transitions to 3D Spiral
    this.container.addEventListener('click', () => {
      if (window.portfolioApp && typeof window.portfolioApp.switchView === 'function') {
        window.portfolioApp.switchView('spiral');
      }
    });
  }

  renderInitialRestingCards() {
    if (this.projects.length < 2) return;

    // Resting card 1 (background tilt)
    const card1 = document.createElement('div');
    card1.className = 'trail-card-item initial-resting-card';
    card1.style.left = '56%';
    card1.style.top = '50%';
    card1.style.transform = 'translate(-50%, -50%) rotate(-5deg) scale(0.95)';
    card1.style.opacity = '0.7';

    const img1 = document.createElement('img');
    img1.src = this.projects[1].image;
    card1.appendChild(img1);
    this.trailArea.appendChild(card1);

    // Resting card 2 (foreground tilt)
    const card2 = document.createElement('div');
    card2.className = 'trail-card-item initial-resting-card';
    card2.style.left = '61%';
    card2.style.top = '52%';
    card2.style.transform = 'translate(-50%, -50%) rotate(3deg) scale(1)';
    card2.style.opacity = '0.95';

    const img2 = document.createElement('img');
    img2.src = this.projects[0].image;
    card2.appendChild(img2);
    this.trailArea.appendChild(card2);

    this.initialCards = [card1, card2];
  }

  clearInitialCards() {
    if (!this.initialCards) return;
    this.initialCards.forEach((c) => {
      c.style.transition = 'opacity 0.4s ease, transform 0.4s ease';
      c.style.opacity = '0';
      c.style.transform += ' scale(0.9)';
      setTimeout(() => {
        if (c.parentNode) c.parentNode.removeChild(c);
      }, 400);
    });
    this.initialCards = [];
  }

  spawnCard(x, y) {
    if (this.projects.length === 0) return;

    const project = this.projects[this.currentIndex];
    this.currentIndex = (this.currentIndex + 1) % this.projects.length;

    const card = document.createElement('div');
    card.className = 'trail-card-item';

    // Random natural organic angle (-8deg to +8deg)
    const angle = (Math.random() * 16 - 8).toFixed(1);

    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
    card.style.transform = `translate(-50%, -50%) rotate(${angle}deg) scale(0.88)`;
    card.style.opacity = '0';
    card.style.transition = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease';

    const img = document.createElement('img');
    img.src = project.image;
    img.alt = project.title;
    img.loading = 'eager';

    card.appendChild(img);
    this.trailArea.appendChild(card);
    this.activeCards.push(card);

    if (window.portfolioSound) {
      window.portfolioSound.playSwoosh();
    }

    requestAnimationFrame(() => {
      card.style.opacity = '1';
      card.style.transform = `translate(-50%, -50%) rotate(${angle}deg) scale(1)`;
    });

    // Schedule fade and cleanup
    setTimeout(() => {
      this.removeCard(card);
    }, 1500);

    if (this.activeCards.length > this.maxCards) {
      const oldest = this.activeCards.shift();
      if (oldest) this.removeCard(oldest);
    }
  }

  removeCard(card) {
    if (!card || !card.parentNode) return;
    card.style.opacity = '0';
    card.style.transform += ' scale(0.92)';
    setTimeout(() => {
      if (card.parentNode) {
        card.parentNode.removeChild(card);
      }
      const idx = this.activeCards.indexOf(card);
      if (idx > -1) {
        this.activeCards.splice(idx, 1);
      }
    }, 350);
  }

  fadeAllCards() {
    this.activeCards.forEach((card, index) => {
      setTimeout(() => {
        this.removeCard(card);
      }, index * 30);
    });
  }
}

window.BentoWorkTrail = BentoWorkTrail;
