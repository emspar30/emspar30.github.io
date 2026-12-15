/**
 * Main Portfolio Application Orchestrator
 * Integrates Bento Box, Avec Anni Cursor Trail, 3D Spiral Helix, Web Audio & Lightbox Modal
 */

class PortfolioApp {
  constructor() {
    this.currentView = 'bento'; // 'bento' | 'spiral'
    this.currentModalProject = null;
    this.currentReelIndex = 0;
    this.reelInterval = null;
    this.featuredProjects = window.portfolioProjects ? window.portfolioProjects.slice(0, 8) : [];

    this.init();
  }

  init() {
    // Sound engine
    window.portfolioSound = new SoundEngine();

    // Visual & interaction engines
    window.portfolioCursor = new PrecisionCursor();
    this.trail = new BentoWorkTrail('.tile-featured-deck');
    this.spiral = new SpiralHelixGallery('#webgl-canvas-container', '#aura-bg-canvas');
    this.paperInspector = new PaperInspector();
    window.paperInspector = this.paperInspector;

    this.setupThemeToggle();
    this.setupViewSwitcher();
    this.setupBentoInteractions();
    this.setupBentoCardTilt();
    this.setupModal();
    this.setupToast();
    this.setupEmailCopy();
    this.setupKeyboardShortcuts();
    this.setupScrollTriggerReveals();
    this.setupLoader();
    this.setupSwipeableStack();
  }

  /* ------------------------------------------------------------------------
     Theme Toggle (Light Mode Default ⟷ Dark Mode)
     ------------------------------------------------------------------------ */
  setupThemeToggle() {
    const themeBtn = document.querySelector('.theme-slider-switch, .theme-toggle-btn');
    const storedTheme = localStorage.getItem('emjay_portfolio_theme') || 'light';

    const applyTheme = (theme) => {
      document.documentElement.setAttribute('data-theme', theme);
      localStorage.setItem('emjay_portfolio_theme', theme);

      if (this.spiral && typeof this.spiral.setTheme === 'function') {
        this.spiral.setTheme(theme);
      }
    };

    // Apply initial theme (default light)
    applyTheme(storedTheme);

    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        applyTheme(newTheme);
        this.showToast(newTheme === 'dark' ? 'Switched to Dark Mode' : 'Switched to Light Mode');
      });
    }
  }

  /* ------------------------------------------------------------------------
     View Switcher: Bento Grid ⟷ 3D Spiral Helix
     ------------------------------------------------------------------------ */
  setupViewSwitcher() {
    // Nav pill buttons: Intro, Work, About
    const navPillBtns = document.querySelectorAll('.nav-pill-btn');
    const openSpiralBtns = document.querySelectorAll('.btn-open-spiral, .btn-explore-more, .btn-explore-works');

    navPillBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const nav = btn.getAttribute('data-nav');
        if (nav === 'intro') {
          this.switchView('bento');
        } else if (nav === 'work') {
          this.switchView('spiral');
        } else if (nav === 'about') {
          if (this.currentView !== 'bento') {
            this.switchView('bento');
            setTimeout(() => {
              const aboutCard = document.getElementById('about-card');
              if (aboutCard) {
                aboutCard.scrollIntoView({ behavior: 'smooth' });
              }
            }, 300);
          } else {
            const aboutCard = document.getElementById('about-card');
            if (aboutCard) {
              aboutCard.scrollIntoView({ behavior: 'smooth' });
            }
          }
        }
      });
    });

    openSpiralBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.switchView('spiral');
      });
    });

    // Resume button
    const resumeBtns = document.querySelectorAll('.btn-resume');
    resumeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.showToast('Opening Emjay’s verified resume (PDF)...');
      });
    });

    // Also support any legacy switch-btn
    const switchBtns = document.querySelectorAll('.switch-btn');
    switchBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.getAttribute('data-view');
        this.switchView(view);
      });
    });

    // Category filter pills in Spiral view
    const catBtns = document.querySelectorAll('.cat-filter-btn');
    catBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        catBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const cat = btn.getAttribute('data-cat');
        if (this.spiral) {
          this.spiral.filterCategory(cat);
        }
      });
    });

    // Gallery View Mode (Spiral vs Grid)
    const modeBtns = document.querySelectorAll('.view-mode-btn');
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = btn.getAttribute('data-mode');
        if (this.spiral) {
          this.spiral.setLayoutMode(mode);
        }
      });
    });
  }

  switchView(view) {
    if (this.currentView === view) return;

    if (view === 'bento' && this.currentView === 'spiral' && this.spiral) {
      // Execute 3D morph outro before returning to Bento Grid
      this.spiral.playOutro(() => {
        this.executeViewSwitch('bento');
      });
      return;
    }

    this.executeViewSwitch(view);
  }

  executeViewSwitch(view) {
    this.currentView = view;

    const bentoView = document.getElementById('bento-view');
    const spiralView = document.getElementById('spiral-view');

    // Update nav pill buttons active state
    const introBtn = document.querySelector('.nav-pill-btn[data-nav="intro"]');
    const workBtn = document.querySelector('.nav-pill-btn[data-nav="work"]');
    if (introBtn && workBtn) {
      if (view === 'spiral') {
        introBtn.classList.remove('active');
        workBtn.classList.add('active');
      } else {
        workBtn.classList.remove('active');
        introBtn.classList.add('active');
      }
    }

    const switchBtns = document.querySelectorAll('.switch-btn');
    switchBtns.forEach((b) => {
      if (b.getAttribute('data-view') === view) {
        b.classList.add('active');
      } else {
        b.classList.remove('active');
      }
    });

    if (view === 'spiral') {
      bentoView.classList.add('view-hidden');
      spiralView.classList.add('view-active');
      if (this.spiral) {
        this.spiral.setActive(true);
        this.spiral.playIntro();
      }
      this.showToast('Entered 3D Spiral Gallery — Drag or Scroll to Spin');
    } else {
      spiralView.classList.remove('view-active');
      bentoView.classList.remove('view-hidden');
      if (this.spiral) {
        this.spiral.setActive(false);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  /* ------------------------------------------------------------------------
     Dynamic 3D Perspective Card Tilt & Specular Light
     ------------------------------------------------------------------------ */
  setupBentoCardTilt() {
    const cards = document.querySelectorAll('.bento-card:not(.tile-featured-deck)');
    cards.forEach((card) => {
      card.addEventListener('mousemove', (e) => {
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        // Specular glow highlight position
        card.style.setProperty('--mouse-x', `${x}px`);
        card.style.setProperty('--mouse-y', `${y}px`);

        // Subtle 3D tilt calculation (-4deg to +4deg)
        const tiltX = ((rect.height / 2 - y) / (rect.height / 2)) * 3.5;
        const tiltY = ((x - rect.width / 2) / (rect.width / 2)) * 3.5;

        card.style.transform = `perspective(1000px) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) translateY(-2px)`;
      });

      card.addEventListener('mouseleave', () => {
        card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0)';
      });
    });
  }

  /* ------------------------------------------------------------------------
     Tile 04: Selected Works Reel Carousel (Auto-playing)
     ------------------------------------------------------------------------ */
  setupReelCarousel() {
    const reelContainer = document.querySelector('.tile-work-reel');
    const prevBtn = document.querySelector('.reel-prev');
    const nextBtn = document.querySelector('.reel-next');
    const previewCard = document.querySelector('.reel-preview-card');

    if (!previewCard || this.featuredProjects.length === 0) return;

    this.updateReelDisplay();

    if (prevBtn) {
      prevBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.portfolioSound) window.portfolioSound.playTick();
        this.currentReelIndex = (this.currentReelIndex - 1 + this.featuredProjects.length) % this.featuredProjects.length;
        this.updateReelDisplay();
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.portfolioSound) window.portfolioSound.playTick();
        this.currentReelIndex = (this.currentReelIndex + 1) % this.featuredProjects.length;
        this.updateReelDisplay();
      });
    }

    previewCard.addEventListener('click', () => {
      const proj = this.featuredProjects[this.currentReelIndex];
      this.openModal(proj);
    });

    // Auto-advance reel every 5 seconds, paused when hovered
    this.startReelTimer();
    if (reelContainer) {
      reelContainer.addEventListener('mouseenter', () => this.stopReelTimer());
      reelContainer.addEventListener('mouseleave', () => this.startReelTimer());
    }
  }

  startReelTimer() {
    this.stopReelTimer();
    this.reelInterval = setInterval(() => {
      this.currentReelIndex = (this.currentReelIndex + 1) % this.featuredProjects.length;
      this.updateReelDisplay();
    }, 4500);
  }

  stopReelTimer() {
    if (this.reelInterval) clearInterval(this.reelInterval);
  }

  updateReelDisplay() {
    const card = document.querySelector('.reel-preview-card');
    if (!card) return;

    const proj = this.featuredProjects[this.currentReelIndex];
    const img = card.querySelector('img');
    const title = card.querySelector('.reel-title');
    const cat = card.querySelector('.reel-category');

    if (img) {
      img.style.opacity = '0.5';
      setTimeout(() => {
        img.src = proj.image;
        img.style.opacity = '1';
      }, 150);
    }
    if (title) title.textContent = proj.title;
    if (cat) cat.textContent = `${proj.category} · ${proj.year}`;
  }

  /* ------------------------------------------------------------------------
     Bento Micro-Interactions & Skill Pill Highlights
     ------------------------------------------------------------------------ */
  setupBentoInteractions() {
    const skillTags = document.querySelectorAll('.skill-tag');
    skillTags.forEach((tag) => {
      tag.addEventListener('click', () => {
        if (window.portfolioSound) window.portfolioSound.playTick();
        const skillName = tag.textContent.trim();
        this.showToast(`Selected Discipline: ${skillName}`);
      });
    });
  }

  /* ------------------------------------------------------------------------
     Project Lightbox / Modal
     ------------------------------------------------------------------------ */
  /* ------------------------------------------------------------------------
     Interactive 3D WebGL Paper Inspector & Notebook Page Turner
     ------------------------------------------------------------------------ */
  setupModal() {
    // Handled interactively by PaperInspector engine
  }

  openModal(project) {
    if (!project) return;
    this.currentModalProject = project;

    const all = (this.spiral && this.spiral.currentFilteredProjects && this.spiral.currentFilteredProjects.length > 0)
      ? this.spiral.currentFilteredProjects
      : window.portfolioProjects;

    if (this.paperInspector) {
      this.paperInspector.open(project, all);
    }

    if (window.portfolioCursor) {
      window.portfolioCursor.resetPill();
    }
  }

  closeModal() {
    if (this.paperInspector) {
      this.paperInspector.close();
    }
  }

  stepModal(step) {
    if (this.paperInspector) {
      this.paperInspector.startPageTurn(step > 0 ? 1.0 : -1.0);
    }
  }

  /* ------------------------------------------------------------------------
     Keyboard Shortcuts
     ------------------------------------------------------------------------ */
  setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      const overlay = document.querySelector('.modal-overlay');
      const isModalOpen = overlay && overlay.classList.contains('modal-active');

      if (isModalOpen) {
        if (e.key === 'Escape') this.closeModal();
        if (e.key === 'ArrowLeft') this.stepModal(-1);
        if (e.key === 'ArrowRight') this.stepModal(1);
        return;
      }

      // Quick view shortcuts
      if (e.key.toLowerCase() === 'b' && this.currentView !== 'bento') {
        this.switchView('bento');
      } else if (e.key.toLowerCase() === 's' && this.currentView !== 'spiral') {
        this.switchView('spiral');
      } else if (e.key.toLowerCase() === 't') {
        const themeBtn = document.querySelector('.theme-slider-switch, .theme-toggle-btn');
        if (themeBtn) themeBtn.click();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Toast Feedback System
     ------------------------------------------------------------------------ */
  setupToast() {
    this.toastEl = document.querySelector('.toast-message');
    this.toastText = document.querySelector('.toast-label');
    this.toastTimeout = null;
  }

  showToast(message) {
    if (!this.toastEl || !this.toastText) return;
    this.toastText.textContent = message;
    this.toastEl.classList.add('toast-visible');

    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      this.toastEl.classList.remove('toast-visible');
    }, 2800);
  }

  /* ------------------------------------------------------------------------
     1-Click Email Copy
     ------------------------------------------------------------------------ */
  setupEmailCopy() {
    const copyBtns = document.querySelectorAll('.btn-email-copy');
    copyBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.portfolioSound) window.portfolioSound.playTick();
        const email = 'emspar30@gmail.com';
        navigator.clipboard.writeText(email).then(() => {
          this.showToast('Email copied to clipboard: ' + email);
        }).catch(() => {
          this.showToast('Contact: ' + email);
        });
      });
    });
  }

  /* ------------------------------------------------------------------------
     Luxury Studio Loading Screen Controller
     ------------------------------------------------------------------------ */
  setupLoader() {
    const loader = document.getElementById('site-loader');
    const progressBar = document.getElementById('loader-progress-bar');
    const pctEl = document.getElementById('loader-pct');
    if (!loader) return;

    let progress = 0;
    const startTime = performance.now();
    const duration = 850; // Ultra-smooth ~0.85s luxury progress

    const updateLoader = (time) => {
      const elapsed = time - startTime;
      progress = Math.min(100, Math.round((elapsed / duration) * 100));

      if (progressBar) progressBar.style.width = `${progress}%`;
      if (pctEl) pctEl.textContent = `${progress}%`;

      if (progress < 100) {
        requestAnimationFrame(updateLoader);
      } else {
        setTimeout(() => {
          loader.classList.add('loader-finished');
          setTimeout(() => {
            loader.style.display = 'none';
          }, 850);
        }, 120);
      }
    };

    requestAnimationFrame(updateLoader);
  }

  /* ------------------------------------------------------------------------
     Interactive Draggable & Swipeable Tech Stack Carousel
     Supports mouse drag and touch swipe with momentum physics
     ------------------------------------------------------------------------ */
  setupSwipeableStack() {
    const viewport = document.getElementById('stack-swipe-viewport');
    const track = document.getElementById('stack-swipe-track');
    if (!viewport || !track) return;

    let isDown = false;
    let startX = 0;
    let scrollLeftPos = 0;
    let velocity = 0;
    let lastX = 0;
    let lastTime = 0;
    let animId = null;

    const getMinOffset = () => {
      const vWidth = viewport.clientWidth;
      const tWidth = track.scrollWidth;
      return Math.min(0, vWidth - tWidth - 8);
    };

    const setPos = (pos) => {
      scrollLeftPos = pos;
      track.style.transform = `translateX(${scrollLeftPos}px)`;
    };

    const onDown = (e) => {
      isDown = true;
      viewport.classList.add('is-dragging');
      cancelAnimationFrame(animId);
      const pageX = (e.touches && e.touches.length) ? e.touches[0].pageX : e.pageX;
      startX = pageX - scrollLeftPos;
      lastX = pageX;
      lastTime = performance.now();
      velocity = 0;
    };

    const onMove = (e) => {
      if (!isDown) return;
      const pageX = (e.touches && e.touches.length) ? e.touches[0].pageX : e.pageX;
      if (pageX === undefined) return;
      const x = pageX - startX;
      const minOffset = getMinOffset();

      // Soft rubber-band resistance beyond track bounds
      let targetX = x;
      if (targetX > 0) {
        targetX = x * 0.25;
      } else if (targetX < minOffset) {
        targetX = minOffset + (x - minOffset) * 0.25;
      }

      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      velocity = (pageX - lastX) / dt;
      lastX = pageX;
      lastTime = now;

      setPos(targetX);
    };

    const onUp = () => {
      if (!isDown) return;
      isDown = false;
      viewport.classList.remove('is-dragging');

      const minOffset = getMinOffset();
      let currentVel = velocity * 18;

      const glide = () => {
        if (Math.abs(currentVel) > 0.4) {
          scrollLeftPos += currentVel;
          currentVel *= 0.88; // Friction

          // Elastic boundary bounce
          if (scrollLeftPos > 0) {
            scrollLeftPos += (0 - scrollLeftPos) * 0.25;
            currentVel *= 0.45;
          } else if (scrollLeftPos < minOffset) {
            scrollLeftPos += (minOffset - scrollLeftPos) * 0.25;
            currentVel *= 0.45;
          }

          track.style.transform = `translateX(${scrollLeftPos}px)`;
          animId = requestAnimationFrame(glide);
        } else {
          // Snap back if beyond edges
          if (scrollLeftPos > 0) {
            setPos(0);
          } else if (scrollLeftPos < minOffset) {
            setPos(minOffset);
          }
        }
      };

      glide();
    };

    viewport.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    viewport.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onUp);
  }

  /* ------------------------------------------------------------------------
     Scroll-Trigger Staggered Card Reveals
     ------------------------------------------------------------------------ */
  setupScrollTriggerReveals() {
    const revealElements = document.querySelectorAll('.reveal-on-scroll');
    if (!('IntersectionObserver' in window)) {
      revealElements.forEach(el => el.classList.add('is-revealed'));
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      });
    }, {
      rootMargin: '0px 0px -40px 0px',
      threshold: 0.1
    });

    revealElements.forEach(el => observer.observe(el));
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.portfolioApp = new PortfolioApp();
});
