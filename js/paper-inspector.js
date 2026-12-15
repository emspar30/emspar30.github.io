/**
 * Interactive 3D WebGL Paper Inspector & Notebook Page-Turner Engine
 * Ultra-realistic tactile paper deformation, cursor hover morphing,
 * and physical 3D cylindrical notebook page curl & turn gestures.
 */

class PaperInspector {
  constructor() {
    this.modalEl = document.getElementById('paper-inspector-modal');
    this.wrapEl = document.getElementById('paper-inspector-canvas-wrap');
    this.canvas = document.getElementById('paper-inspector-canvas');

    this.isOpen = false;
    this.projects = [];
    this.currentIndex = 0;
    this.textures = {};

    // Three.js instances
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2(-10, -10);

    // Dimensions (Standard 3:4 Art / Poster Paper Proportion)
    this.cardWidth = 8.6;
    this.cardHeight = 11.4;
    this.geometry = null;

    // Meshes
    this.paperMesh = null;        // Current active turning sheet
    this.underneathMesh = null;   // Page revealed underneath
    this.shadowMesh = null;       // Drop shadow under paper

    // Interactive State
    this.isHovered = false;
    this.hoverIntensity = 0.0;
    this.hoverUv = new THREE.Vector2(0.5, 0.5);

    // Gesture & Page Turning State
    this.isPointerDown = false;
    this.pointerDownPos = { x: 0, y: 0 };
    this.pointerDownTime = 0;
    this.activeTurnSide = null; // 'right' (next) or 'left' (prev)
    this.isClickOutside = false;
    this.isPageTurning = false;
    this.longPressTimer = null;
    this.isLongPressed = false;

    // Curl animation values (0.0 = flat, 1.0 = fully turned)
    this.curlProgress = 0.0;
    this.targetCurl = 0.0;
    this.curlDirection = 1.0; // +1.0 = turning from right to left, -1.0 = turning from left to right

    // Textures & Loader
    this.textureLoader = new THREE.TextureLoader();

    if (this.canvas) {
      this.init();
    }
  }

  init() {
    const w = window.innerWidth;
    const h = window.innerHeight;

    // Scene
    this.scene = new THREE.Scene();

    // Camera
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    this.updateCameraDistance(w, h);

    // WebGL Renderer with High-DPI support
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.setupPaperMeshes();
    this.bindEvents();
    this.render();
  }

  updateCameraDistance(w, h) {
    // Dynamic adaptive distance: paper fits viewport generously
    const aspect = w / h;
    if (aspect < 0.75) {
      // Mobile portrait
      this.camera.position.z = 21.5;
    } else if (aspect < 1.2) {
      this.camera.position.z = 18.5;
    } else {
      // Desktop
      this.camera.position.z = 16.5;
    }
    this.camera.updateProjectionMatrix();
  }

  setupPaperMeshes() {
    // High subdivision mesh (64 columns x 80 rows = 5,120 vertices) for liquid paper bending & curling
    this.geometry = new THREE.PlaneGeometry(this.cardWidth, this.cardHeight, 64, 80);

    // Materials using custom tactile shaders
    this.paperMaterial = this.createPaperShaderMaterial();
    this.underneathMaterial = this.createUnderneathShaderMaterial();

    // Underneath Sheet (the page revealed below when curling)
    this.underneathMesh = new THREE.Mesh(this.geometry, this.underneathMaterial);
    this.underneathMesh.position.set(0, 0, -0.06);
    this.scene.add(this.underneathMesh);

    // Soft drop shadow closely under the notebook / paper
    const shadowGeo = new THREE.PlaneGeometry(this.cardWidth * 1.08, this.cardHeight * 1.08);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.createShadowTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.position.set(0, -0.15, -0.16);
    this.scene.add(this.shadowMesh);

    // Active Top Paper Sheet (morphs on hover & curls during page turn)
    this.paperMesh = new THREE.Mesh(this.geometry, this.paperMaterial);
    this.paperMesh.position.set(0, 0, 0);
    this.scene.add(this.paperMesh);
  }

  createShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 160;
    const ctx = c.getContext('2d');
    ctx.filter = 'blur(12px)';
    ctx.fillStyle = '#000000';
    ctx.fillRect(16, 16, c.width - 32, c.height - 32);
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  createPaperShaderMaterial() {
    const vertexShader = `
      uniform float uTime;
      uniform float uHover;
      uniform vec2 uMouse;
      uniform float uAspect;
      uniform float uCurl;          // 0.0 = flat, 1.0 = fully turned
      uniform float uCurlDir;       // +1.0 = turn forward (from right), -1.0 = turn backward (from left)
      varying vec2 vUv;
      varying vec3 vNormal;
      varying float vLift;

      // Natural Paper Height & Hover Morph Function (Matches 3D Spiral physics)
      float paperMorphHeight(vec2 uv) {
        // Resting sheet: soft bow + slow breathing flutter
        float h = sin(uv.x * 3.14159) * 0.12;
        h += sin(uTime * 1.2 + uv.y * 2.8) * 0.035 * sin(uv.x * 3.14159);
        
        // Natural corner curls (bottom-right and top-right subtle lift)
        float cornerBR = pow(uv.x, 3.2) * pow(1.0 - uv.y, 3.2) * 0.28;
        float cornerTR = pow(uv.x, 3.2) * pow(uv.y, 3.2) * 0.18;
        h += cornerBR + cornerTR;

        // Interactive hover morph (bulge towards cursor + concentric ripples + corner peel)
        if (uHover > 0.001) {
          vec2 d2 = (uv - uMouse) * vec2(uAspect, 1.0);
          float d = length(d2);
          
          // Smooth gaussian paper bulge towards cursor
          float bulge = exp(-d * d * 5.2) * 1.25;
          // Organic elastic wave ripples radiating from cursor
          float ripple = sin(d * 18.0 - uTime * 6.5) * exp(-d * 2.8) * 0.16;
          // Far corner lift/peel responding to cursor
          vec2 far = vec2(1.0) - step(vec2(0.5), uMouse);
          float peel = pow(clamp(1.0 - length(uv - far) / 1.414, 0.0, 1.0), 3.0) * 0.75;
          
          h += uHover * (bulge + ripple + peel);
        }
        return h;
      }

      // Physical Cylindrical Notebook Page-Turn Curl Algorithm
      vec3 computeCylindricalPageCurl(vec3 basePos, vec2 uv) {
        if (uCurl <= 0.0001) {
          basePos.z += paperMorphHeight(uv);
          return basePos;
        }

        float dir = uCurlDir; // +1.0 = right-to-left, -1.0 = left-to-right
        float p = clamp(uCurl, 0.0, 1.0);
        float u = uv.x;

        // Distance from peeling origin (0 at turning edge, 1 at spine)
        float distFromOrigin = (dir > 0.0) ? (1.0 - u) : u;

        // Diagonal corner lead (in a real book, top/bottom corner leads the turn)
        float cornerLead = (uv.y - 0.5) * 0.22 * (1.0 - p);
        float effectiveDist = distFromOrigin + cornerLead;

        // Cylinder sweeps across the page from 0.0 to 2.2
        float cylinderPos = p * 2.2;
        // Radius expands gracefully during mid-turn
        float R = 0.22 + 0.12 * sin(p * 3.14159);
        float piR = 3.14159265 * R;

        vec3 outPos = basePos;
        float hoverFactor = (1.0 - p);
        float hoverH = paperMorphHeight(uv) * hoverFactor;

        if (effectiveDist < cylinderPos) {
          float delta = cylinderPos - effectiveDist;
          float cardW = 8.6;

          if (delta < piR) {
            // Wrapping around the cylinder (peeling up & curling)
            float theta = delta / R;
            float rollX = (dir > 0.0) ? (1.0 - (cylinderPos - R * sin(theta))) : (cylinderPos - R * sin(theta));
            float rollZ = R * (1.0 - cos(theta)) * 4.4 + 0.04 + hoverH;

            outPos.x = (rollX - 0.5) * cardW;
            outPos.z = rollZ;
            outPos.y += sin(theta) * 0.25 * (uv.y - 0.5);
          } else {
            // Past cylinder apex: turned over to the other side
            float past = delta - piR;
            float flatX = (dir > 0.0) ? (1.0 - (cylinderPos + past)) : (cylinderPos + past);
            float flatZ = (2.0 * R) * 4.4 * (1.0 - p * 0.45) + 0.04;

            outPos.x = (flatX - 0.5) * cardW;
            outPos.z = max(0.02, flatZ);
          }
        } else {
          outPos.z += hoverH;
        }

        return outPos;
      }

      void main() {
        vUv = uv;
        vec3 morphedPos = computeCylindricalPageCurl(position, uv);
        vLift = morphedPos.z;

        // Dynamic finite-difference normal calculation for tactile paper lighting
        float eps = 0.015;
        vec3 pX = computeCylindricalPageCurl(position + vec3(eps, 0.0, 0.0), uv + vec2(eps / 8.6, 0.0));
        vec3 pY = computeCylindricalPageCurl(position + vec3(0.0, eps, 0.0), uv + vec2(0.0, eps / 11.4));
        vNormal = normalize(cross(pX - morphedPos, pY - morphedPos));

        vec4 mv = modelViewMatrix * vec4(morphedPos, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `;

    const fragmentShader = `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uHover;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying float vLift;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        // Archival fine paper texture & fibers
        float grain = hash(vUv * 850.0) * 0.045;
        vec3 paperColor = vec3(0.985, 0.98, 0.965) - grain;

        // Directional warm gallery light with specular paper sheen
        vec3 lightDir = normalize(vec3(0.35, 0.5, 1.0));
        vec3 viewDir = normalize(vec3(0.0, 0.0, 1.0));
        float diff = max(dot(vNormal, lightDir), 0.0);
        
        // Specular paper sheen (fine velvet paper gloss)
        vec3 halfDir = normalize(lightDir + viewDir);
        float spec = pow(max(dot(vNormal, halfDir), 0.0), 16.0) * 0.22;
        
        float lighting = 0.82 + diff * 0.26 + spec;

        vec3 col;
        if (gl_FrontFacing) {
          // Front: Full-bleed high resolution artwork with paper fiber blend
          vec3 ink = texture2D(uMap, vUv).rgb;
          ink = mix(ink, ink * paperColor, 0.12);
          col = ink * lighting;
        } else {
          // Back: Mirrored frosted bleed-through with soft paper fibers (notebook page back)
          vec2 backUv = vec2(1.0 - vUv.x, vUv.y);
          vec3 blurredArt = texture2D(uMap, backUv).rgb * 0.35;
          blurredArt += texture2D(uMap, backUv + vec2(0.012, 0.0)).rgb * 0.16;
          blurredArt += texture2D(uMap, backUv - vec2(0.012, 0.0)).rgb * 0.16;
          blurredArt += texture2D(uMap, backUv + vec2(0.0, 0.012)).rgb * 0.16;
          blurredArt += texture2D(uMap, backUv - vec2(0.012, 0.0)).rgb * 0.16;
          
          vec3 pageBack = mix(paperColor, blurredArt, 0.24) * 0.94;
          col = pageBack * (0.78 + diff * 0.28 + spec * 0.15);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    return new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
      transparent: false,
      uniforms: {
        uMap: { value: null },
        uTime: { value: 0 },
        uHover: { value: 0 },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) },
        uAspect: { value: this.cardWidth / this.cardHeight },
        uCurl: { value: 0 },
        uCurlDir: { value: 1.0 }
      }
    });
  }

  createUnderneathShaderMaterial() {
    // Underneath sheet stays flat with rolling contact shadow cast by turning page
    const vertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    const fragmentShader = `
      uniform sampler2D uMap;
      uniform float uCurl;
      uniform float uCurlDir;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        float grain = hash(vUv * 850.0) * 0.045;
        vec3 paperColor = vec3(0.985, 0.98, 0.965) - grain;
        vec3 ink = texture2D(uMap, vUv).rgb;
        ink = mix(ink, ink * paperColor, 0.12);

        // Dynamic contact shadow under the curling sheet
        float dist = (uCurlDir > 0.0) ? (1.0 - vUv.x) : vUv.x;
        float curlPos = uCurl * 1.6;
        float shadowCore = exp(-pow(dist - curlPos, 2.0) * 16.0) * 0.38;
        float ambientCover = (1.0 - smoothstep(0.0, 0.8, uCurl)) * 0.15 * (1.0 - dist);
        float shadow = clamp(1.0 - (shadowCore + ambientCover), 0.4, 1.0);

        gl_FragColor = vec4(ink * shadow, 1.0);
      }
    `;

    return new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: THREE.FrontSide,
      uniforms: {
        uMap: { value: null },
        uCurl: { value: 0 },
        uCurlDir: { value: 1.0 }
      }
    });
  }

  getTexture(imagePath) {
    if (!this.textures[imagePath]) {
      const tex = this.textureLoader.load(encodeURI(imagePath));
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      this.textures[imagePath] = tex;
    }
    return this.textures[imagePath];
  }

  /**
   * Optional hooks used by the lead-magnet book and email poster views
   * (js/collections.js). Both are cleared every time the inspector closes.
   *   onPageChange(index, total) — called after a page turn finishes
   *   onClose(index)             — called once when the inspector closes
   * opts.instant skips the scale-in entrance (the caller animates its own entrance).
   */
  open(project, allProjects = null, opts = {}) {
    this.projects = (allProjects && allProjects.length > 0) ? allProjects : (window.portfolioProjects || [project]);
    this.currentIndex = this.projects.findIndex(p => p.id === project.id);
    if (this.currentIndex === -1) this.currentIndex = 0;

    this.isOpen = true;
    this.curlProgress = 0.0;
    this.targetCurl = 0.0;
    this.hoverIntensity = 0.0;
    this.isPointerDown = false;
    this.isPageTurning = false;
    this.isLongPressed = false;
    this.activeTurnSide = null;

    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }

    // Load active and underneath textures
    this.updateActivePageTextures();

    if (this.modalEl) {
      this.modalEl.classList.add('modal-active');
    }
    document.body.style.overflow = 'hidden';

    this.onResize();

    // Scale-in entrance animation
    if (this.paperMesh) {
      const s = opts.instant ? 1.0 : 0.85;
      this.paperMesh.scale.set(s, s, s);
      this.underneathMesh.scale.set(s, s, s);
      this.shadowMesh.scale.set(s, s, s);
      this.paperMesh.rotation.set(0, 0, 0);
      this.underneathMesh.rotation.set(0, 0, 0);
    }

    if (window.portfolioSound && typeof window.portfolioSound.playModalOpen === 'function') {
      window.portfolioSound.playModalOpen();
    }
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;

    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }

    if (this.modalEl) {
      this.modalEl.classList.remove('modal-active');
    }
    document.body.style.overflow = '';

    if (window.portfolioCursor && typeof window.portfolioCursor.resetPill === 'function') {
      window.portfolioCursor.resetPill();
    }

    if (window.portfolioSound && typeof window.portfolioSound.playModalClose === 'function') {
      window.portfolioSound.playModalClose();
    }

    this.onPageChange = null;
    if (typeof this.onClose === 'function') {
      const cb = this.onClose;
      this.onClose = null;
      cb(this.currentIndex);
    }
  }

  updateActivePageTextures() {
    const cur = this.projects[this.currentIndex];
    if (!cur) return;

    // Current top sheet
    const topTex = this.getTexture(cur.image);
    this.paperMaterial.uniforms.uMap.value = topTex;

    // Underneath sheet based on next direction
    const nextIdx = (this.currentIndex + 1) % this.projects.length;
    const underTex = this.getTexture(this.projects[nextIdx].image);
    this.underneathMaterial.uniforms.uMap.value = underTex;

    this.paperMaterial.uniforms.uCurl.value = 0.0;
    this.underneathMaterial.uniforms.uCurl.value = 0.0;
  }

  bindEvents() {
    window.addEventListener('resize', () => this.onResize());

    // Keyboard ESC to close, arrows to turn
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') {
        this.close();
      } else if (e.key === 'ArrowRight') {
        this.startPageTurn(1.0);
      } else if (e.key === 'ArrowLeft') {
        this.startPageTurn(-1.0);
      }
    });

    // Direct click on backdrop overlay exits
    if (this.modalEl) {
      this.modalEl.addEventListener('click', (e) => {
        if (!this.isOpen) return;
        if (e.target === this.modalEl) {
          this.close();
        }
      });
    }

    const wrap = this.wrapEl || this.canvas;

    const handleDown = (clientX, clientY) => {
      if (!this.isOpen) return;

      this.pointerDownPos = { x: clientX, y: clientY };
      this.pointerDownTime = performance.now();
      this.isPointerDown = true;
      this.isLongPressed = false;

      // Raycast to check if clicked ON the paper sheet or OUTSIDE
      this.updateMouseVectorXY(clientX, clientY);
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const hits = this.raycaster.intersectObject(this.paperMesh);

      if (hits.length === 0) {
        // Clicked OUTSIDE the paper card!
        this.isClickOutside = true;
        this.activeTurnSide = null;
      } else {
        // Clicked ON the paper card!
        this.isClickOutside = false;
        const uv = hits[0].uv;

        // Long-press and swipe works on both sides:
        // Right side (uv.x > 0.45) turns forward to next artwork
        // Left side (uv.x <= 0.45) turns backward to previous artwork
        if (uv.x > 0.45) {
          this.activeTurnSide = 'right'; // Next page
          this.curlDirection = 1.0;
          const nextIdx = (this.currentIndex + 1) % this.projects.length;
          this.underneathMaterial.uniforms.uMap.value = this.getTexture(this.projects[nextIdx].image);
          this.underneathMaterial.uniforms.uCurlDir.value = 1.0;
        } else {
          this.activeTurnSide = 'left'; // Prev page
          this.curlDirection = -1.0;
          const prevIdx = (this.currentIndex - 1 + this.projects.length) % this.projects.length;
          this.underneathMaterial.uniforms.uMap.value = this.getTexture(this.projects[prevIdx].image);
          this.underneathMaterial.uniforms.uCurlDir.value = -1.0;
        }

        // Immediate tactile response: corner lifts slightly on press
        this.targetCurl = 0.08;

        // Long-press timer: holding down expands the corner lift
        if (this.longPressTimer) clearTimeout(this.longPressTimer);
        this.longPressTimer = setTimeout(() => {
          if (this.isPointerDown && !this.isClickOutside) {
            this.isLongPressed = true;
            this.targetCurl = 0.14;
            if (window.portfolioSound && typeof window.portfolioSound.playTick === 'function') {
              window.portfolioSound.playTick();
            }
          }
        }, 180);
      }
    };

    const handleMove = (clientX, clientY) => {
      if (!this.isOpen) return;

      this.updateMouseVectorXY(clientX, clientY);

      if (this.isPointerDown && !this.isClickOutside && this.activeTurnSide) {
        // Swiping / Dragging Page Turn
        const dx = clientX - this.pointerDownPos.x;
        const dragThreshold = 4;

        if (Math.abs(dx) > dragThreshold) {
          this.isPageTurning = true;
          const swipeSpan = Math.min(window.innerWidth * 0.38, 420);

          if (this.activeTurnSide === 'right') {
            // Dragging left peels right edge forward
            const progress = Math.max(0.0, -dx / swipeSpan);
            this.targetCurl = Math.max(0.08, Math.min(1.0, 0.08 + progress * 0.92));
          } else {
            // Dragging right peels left edge backward
            const progress = Math.max(0.0, dx / swipeSpan);
            this.targetCurl = Math.max(0.08, Math.min(1.0, 0.08 + progress * 0.92));
          }
        }
      } else {
        // Raycast for hover state and paper morphing
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const hits = this.raycaster.intersectObject(this.paperMesh);

        if (hits.length > 0) {
          this.isHovered = true;
          this.hoverUv.copy(hits[0].uv);

          // Update magnetic cursor pill
          if (window.portfolioCursor) {
            if (this.hoverUv.x > 0.48) {
              window.portfolioCursor.setPill('SWIPE ➔', 'paper');
            } else {
              window.portfolioCursor.setPill('⬅ SWIPE', 'paper');
            }
          }
        } else {
          this.isHovered = false;
          if (window.portfolioCursor) {
            window.portfolioCursor.setPill('CLICK TO EXIT', 'default');
          }
        }
      }
    };

    const handleUp = (clientX, clientY) => {
      if (!this.isOpen || !this.isPointerDown) return;
      this.isPointerDown = false;

      if (this.longPressTimer) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }

      const totalDist = Math.hypot(clientX - this.pointerDownPos.x, clientY - this.pointerDownPos.y);

      // 1. CLICK OUTSIDE TO EXIT:
      // "Then to exit I just want to click outside of it."
      if (this.isClickOutside && totalDist < 16) {
        this.close();
        return;
      }

      // 2. PAGE TURN COMPLETION OR SPRING BACK:
      const swipeDist = Math.abs(clientX - this.pointerDownPos.x);
      const elapsed = performance.now() - this.pointerDownTime;
      const isQuickFlick = (swipeDist > 30 && elapsed < 400);
      const isSwipeCompleted = (this.targetCurl > 0.28 || swipeDist > 65);

      if (this.isPageTurning || isSwipeCompleted || isQuickFlick) {
        this.isPageTurning = false;

        if (isSwipeCompleted || isQuickFlick) {
          // Complete page flip to next/previous artwork!
          this.completePageTurn();
        } else {
          // Cancel turn: spring back flat
          this.targetCurl = 0.0;
        }
      } else {
        // Released without drag: spring back flat
        this.targetCurl = 0.0;
      }

      this.activeTurnSide = null;
      this.isClickOutside = false;
    };

    // Pointer Events: Handles mouse hover morph, long-press, swipe, and click outside to exit
    wrap.addEventListener('pointerdown', (e) => handleDown(e.clientX, e.clientY));
    window.addEventListener('pointermove', (e) => handleMove(e.clientX, e.clientY));
    window.addEventListener('pointerup', (e) => handleUp(e.clientX, e.clientY));

    // Touch event fallback
    wrap.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches[0]) handleDown(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches[0]) handleMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    window.addEventListener('touchend', (e) => {
      const touch = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : (e.touches && e.touches[0]);
      if (touch) handleUp(touch.clientX, touch.clientY);
      else handleUp(this.pointerDownPos.x, this.pointerDownPos.y);
    });
  }

  updateMouseVectorXY(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  startPageTurn(dir = 1.0) {
    if (this.isPageTurning) return;
    this.curlDirection = dir;
    const destIdx = dir > 0
      ? (this.currentIndex + 1) % this.projects.length
      : (this.currentIndex - 1 + this.projects.length) % this.projects.length;

    this.underneathMaterial.uniforms.uMap.value = this.getTexture(this.projects[destIdx].image);
    this.underneathMaterial.uniforms.uCurlDir.value = dir;
    this.isPageTurning = true;
    this.completePageTurn();
  }

  completePageTurn() {
    this.targetCurl = 1.0;

    // Play tactile paper flip rustle sound
    if (window.portfolioSound && typeof window.portfolioSound.playPageFlip === 'function') {
      window.portfolioSound.playPageFlip();
    }

    // When curl reaches 1.0 in render loop, current index will update and reset curl
    this.pendingIndexChange = this.curlDirection > 0
      ? (this.currentIndex + 1) % this.projects.length
      : (this.currentIndex - 1 + this.projects.length) % this.projects.length;
  }

  onResize() {
    if (!this.renderer || !this.camera) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.updateCameraDistance(w, h);
    this.renderer.setSize(w, h);
  }

  render() {
    requestAnimationFrame(() => this.render());
    if (!this.isOpen) return;

    const time = performance.now() * 0.001;

    // Ease paper entrance scale
    if (this.paperMesh && this.paperMesh.scale.x < 0.999) {
      const s = this.paperMesh.scale.x + (1.0 - this.paperMesh.scale.x) * 0.12;
      this.paperMesh.scale.set(s, s, s);
      this.underneathMesh.scale.set(s, s, s);
      this.shadowMesh.scale.set(s, s, s);
    }

    // Ease Hover Intensity
    const targetHover = (this.isHovered && this.curlProgress < 0.06) ? 1.0 : 0.0;
    this.hoverIntensity += (targetHover - this.hoverIntensity) * 0.1;

    // Ease Curl Progress
    const curlLerpSpeed = this.isPointerDown ? 0.24 : 0.11;
    this.curlProgress += (this.targetCurl - this.curlProgress) * curlLerpSpeed;

    // Check if page turn has fully flipped over
    if (this.pendingIndexChange !== undefined && this.curlProgress > 0.91) {
      this.currentIndex = this.pendingIndexChange;
      this.pendingIndexChange = undefined;
      this.curlProgress = 0.0;
      this.targetCurl = 0.0;
      this.isPageTurning = false;
      this.updateActivePageTextures();
      if (typeof this.onPageChange === 'function') {
        this.onPageChange(this.currentIndex, this.projects.length);
      }
    }

    // Dynamic 3D Paper Tilt towards cursor (feels tactile and alive)
    if (this.paperMesh) {
      const curlFade = 1.0 - Math.min(1.0, this.curlProgress * 1.5);
      const targetTiltY = (this.hoverUv.x - 0.5) * 0.22 * curlFade * this.hoverIntensity;
      const targetTiltX = -(this.hoverUv.y - 0.5) * 0.18 * curlFade * this.hoverIntensity;

      this.paperMesh.rotation.y += (targetTiltY - this.paperMesh.rotation.y) * 0.1;
      this.paperMesh.rotation.x += (targetTiltX - this.paperMesh.rotation.x) * 0.1;
      this.underneathMesh.rotation.y = this.paperMesh.rotation.y;
      this.underneathMesh.rotation.x = this.paperMesh.rotation.x;
      this.shadowMesh.rotation.y = this.paperMesh.rotation.y * 0.5;
      this.shadowMesh.rotation.x = this.paperMesh.rotation.x * 0.5;
    }

    // Update Top Sheet Shader Uniforms
    const u = this.paperMaterial.uniforms;
    u.uTime.value = time;
    u.uHover.value = this.hoverIntensity;
    u.uMouse.value.lerp(this.hoverUv, 0.16);
    u.uCurl.value = this.curlProgress;
    u.uCurlDir.value = this.curlDirection;

    // Update Underneath Sheet Uniforms
    this.underneathMaterial.uniforms.uCurl.value = this.curlProgress;

    // Render 3D Paper Scene
    this.renderer.render(this.scene, this.camera);
  }
}

// Global instance
window.PaperInspector = PaperInspector;
