/**
 * "Gallery Play" Three.js 3D Cylindrical Spiral Helix Experience
 * Continuous Infinite Scrolling Loop (Zero Snap/Teleport), Spaced Layout & Top Blur Vignette
 */

class SpiralHelixGallery {
  constructor(containerSelector, auraCanvasSelector) {
    this.container = document.querySelector(containerSelector);
    this.auraCanvas = document.querySelector(auraCanvasSelector);
    if (!this.container) return;

    this.projects = window.portfolioProjects || [];
    this.currentFilteredProjects = this.projects;
    this.cardMeshes = [];
    this.textureLoader = new THREE.TextureLoader();
    this.projectTextures = {};

    // Scene & Camera
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.helixGroup = null;

    // Movement & Continuous Infinite Loop State
    this.scrollPos = { current: 0, target: 0, vel: 0 };
    this.orbitRotation = { current: 0, target: 0, vel: 0 };
    this.lastInputTime = 0;

    this.isDragging = false;
    this.pointerDownPos = { x: 0, y: 0 };
    this.lastPointerPos = { x: 0, y: 0 };
    this.dragDistance = 0;

    // Raycaster
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2(-999, -999);
    this.hoveredMesh = null;

    // Gallery View Mode: 'spiral' | 'grid'
    this.layoutMode = 'spiral';
    this.modeProgress = 0.0; // 0 = 100% spiral, 1 = 100% grid
    this.targetModeProgress = 0.0;

    // 3D Grid Pan Physics
    this.gridPan = {
      x: 0,
      targetX: 0,
      velX: 0,
      y: 0,
      targetY: 0,
      velY: 0
    };

    // Dummy objects for smooth slerp rotation between spiral & grid
    this.dummySpiral = new THREE.Object3D();
    this.dummyGrid = new THREE.Object3D();

    // Transitions & Filter Morph
    this.isTransitioning = false;
    this.transitionType = 'none';
    this.transitionStart = 0;
    this.transitionDuration = 400;
    this.outroCallback = null;

    this.filterMorphTime = 0;
    this.activeFilter = 'all';

    // Cinematic Fast Spin Intro & Ambient Drift state
    this.isSpinIntro = false;
    this.spinStartTime = 0;
    this.spinDuration = 2400; // 2.4s cinematic deceleration
    this.spinStartPos = 0;
    this.spinTargetPos = 0;
    this.spinTotalDistance = 0;
    this.spinTargetIndex = 0;
    this.ambientDriftSpeed = 0.0016; // smooth & slow continuous movement

    // Thermal Aura state
    this.auraCtx = this.auraCanvas ? this.auraCanvas.getContext('2d') : null;
    this.auraBlobs = [];

    this.isActive = false;
    this.init();
  }

  init() {
    this.preloadTextures();
    this.setupScene();
    this.setupHelix();
    this.setupAuraBackground();
    this.bindEvents();
    this.render();
  }

  preloadTextures() {
    this.projects.forEach((proj) => {
      const tex = this.textureLoader.load(encodeURI(proj.image));
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      this.projectTextures[proj.id] = tex;
    });
  }

  setupScene() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();

    // Perspective camera with adaptive mobile distance
    const fov = 45;
    this.camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 100);
    this.baseCameraZ = width < 768 ? 31 : 24.5;
    this.targetCameraZ = this.baseCameraZ;
    this.camera.position.set(0, 0, this.baseCameraZ);

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.container.appendChild(this.renderer.domElement);

    this.helixGroup = new THREE.Group();
    this.scene.add(this.helixGroup);

    // Soft Ambient lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.4);
    this.scene.add(ambientLight);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    this.scene.fog = new THREE.FogExp2(isDark ? 0x070709 : 0xf5f5f8, 0.011);
  }

  setupHelix() {
    // Full helical cylinder slots (at least 27; grows so every carousel gets a slot)
    const total = Math.max(27, this.projects.length);
    
    // Aesthetic spacing: clean breathing gap (~0.36 units), no obscuring overlap
    const radius = 12.0;
    const angleStep = 0.355; // Arc distance = 12.0 * 0.355 = 4.26 units
    const verticalStep = 1.15; // Vertical rise per card

    const cardWidth = 3.9; // Horizontal gap = 4.26 - 3.90 = 0.36 units
    const cardHeight = 5.1;
    // Highly subdivided so the sheet can bend, ripple and curl like paper
    const cardGeo = new THREE.PlaneGeometry(cardWidth, cardHeight, 40, 52);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    // Soft contact shadow closely under each sheet (clean hairline, no thick border halo)
    const shadowGeo = new THREE.PlaneGeometry(cardWidth * 1.05, cardHeight * 1.05);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.createShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: isDark ? 0.35 : 0.18,
      color: 0x000000
    });

    // Shared fog uniforms (handled manually inside the paper shader)
    this.paperFog = {
      color: new THREE.Color(isDark ? 0x070709 : 0xf5f5f8),
      density: 0.011
    };
    this.paperTint = new THREE.Color(isDark ? 0xe9e5dc : 0xfbf9f4);

    for (let i = 0; i < total; i++) {
      const proj = this.projects[i % this.projects.length];
      const cardGroup = new THREE.Group();

      const texture = this.projectTextures[proj.id] || this.textureLoader.load(encodeURI(proj.image));
      const cardMat = this.createPaperMaterial(texture, cardWidth / cardHeight, i);

      const cardMesh = new THREE.Mesh(cardGeo, cardMat);
      cardMesh.userData = { project: proj, slotIndex: i };

      const shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
      shadowMesh.position.set(0.08, -0.14, -0.22);
      shadowMesh.renderOrder = -1;

      cardGroup.add(shadowMesh);
      cardGroup.add(cardMesh);

      cardGroup.userData = {
        slotIndex: i,
        hoverScale: 1,
        hover: 0,
        mouse: new THREE.Vector2(0.5, 0.5)
      };

      this.helixGroup.add(cardGroup);
      this.cardMeshes.push(cardMesh);
    }

    this.helixRadius = radius;
    this.angleStep = angleStep;
    this.verticalStep = verticalStep;
    this.totalLoopHeight = total * verticalStep; // 31.05 units
  }

  createShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 160;
    const ctx = c.getContext('2d');
    ctx.filter = 'blur(10px)';
    ctx.fillStyle = '#fff';
    ctx.fillRect(18, 18, c.width - 36, c.height - 36);
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  createPaperMaterial(texture, aspect, seed) {
    const vertexShader = `
      uniform float uTime;
      uniform float uHover;
      uniform vec2 uMouse;
      uniform float uAspect;
      uniform float uSeed;
      uniform float uVelocity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying float vViewZ;
      varying float vLift;

      // Height field of the paper sheet (local +z faces the viewer)
      float paperHeight(vec2 uv) {
        // Resting sheet: soft bow + slow breathing flutter
        float h = sin(uv.x * 3.14159) * 0.08;
        h += sin(uTime * 0.9 + uv.y * 2.6 + uSeed) * 0.025 * uv.x;
        // Bottom corner gently lifting off the surface
        float corner = pow(uv.x, 3.0) * pow(1.0 - uv.y, 3.0);
        h += corner * (0.14 + 0.04 * sin(uTime * 1.3 + uSeed));

        // PHYSICAL SWIPING / SCROLLING MORPH:
        // 1. Aerodynamic drag curvature: bows backward/forward against velocity
        float dragBowing = -uVelocity * sin(uv.y * 3.14159) * 2.2;
        // 2. Trailing edge flutter ripples (slipstream wind physics)
        float flutter = sin(uv.y * 14.0 - uTime * 28.0 * sign(uVelocity + 0.0001)) * sin(uv.x * 3.14159) * (uVelocity * 0.7);
        // 3. Corner whip
        float cornerWhip = (uv.y - 0.5) * uVelocity * 1.4 * (1.0 - pow(2.0 * uv.x - 1.0, 2.0));
        h += dragBowing + flutter + cornerWhip;

        // Hover morph: sheet bulges towards the cursor and ripples outward
        vec2 d2 = (uv - uMouse) * vec2(uAspect, 1.0);
        float d = length(d2);
        float bulge = exp(-d * d * 5.0) * 0.55;
        float ripple = sin(d * 22.0 - uTime * 7.0) * exp(-d * 3.2) * 0.07;
        // The whole page curls a little, peeling at the far corner
        vec2 far = vec2(1.0) - step(vec2(0.5), uMouse);
        float peel = pow(1.0 - length(uv - far) / 1.4142, 4.0) * 0.5;
        h += uHover * (bulge + ripple + peel);
        return h;
      }

      void main() {
        vUv = uv;
        float e = 0.01;
        float h  = paperHeight(uv);
        float hx = paperHeight(uv + vec2(e, 0.0));
        float hy = paperHeight(uv + vec2(0.0, e));
        vec3 pos = position;
        pos.z += h;
        vLift = h;

        // Finite-difference normal for paper shading
        vec3 tx = vec3(e * 3.9, 0.0, hx - h);
        vec3 ty = vec3(0.0, e * 5.1, hy - h);
        vNormal = normalize(cross(tx, ty));

        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        vViewZ = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `;

    const fragmentShader = `
      uniform sampler2D uMap;
      uniform float uHover;
      uniform vec3 uPaper;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uAspect;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying float vViewZ;
      varying float vLift;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        // Paper fibres + fine grain
        float grain = hash(vUv * 900.0 + uSeed) * 0.05;
        float fibre = noise(vUv * vec2(18.0, 140.0) + uSeed) * 0.04;
        vec3 paper = uPaper * (0.97 - grain * 0.6 - fibre * 0.5);

        vec3 col;
        if (gl_FrontFacing) {
          // Front: Full-bleed artwork (clean edges, zero thick border)
          vec3 frontInk = texture2D(uMap, vUv).rgb;
          frontInk = mix(frontInk, frontInk * paper * 1.02, 0.18);
          col = frontInk;
        } else {
          // Back: Reverse horizontal UV + high-fidelity blurred artwork with frosted bleed-through
          vec2 backUv = vec2(1.0 - vUv.x, vUv.y);
          vec3 blurredArt = vec3(0.0);
          float b1 = 0.012;
          float b2 = 0.024;

          blurredArt += texture2D(uMap, backUv).rgb * 0.20;
          blurredArt += texture2D(uMap, backUv + vec2( b1,  0.0)).rgb * 0.11;
          blurredArt += texture2D(uMap, backUv + vec2(-b1,  0.0)).rgb * 0.11;
          blurredArt += texture2D(uMap, backUv + vec2(0.0,   b1)).rgb * 0.11;
          blurredArt += texture2D(uMap, backUv + vec2(0.0,  -b1)).rgb * 0.11;
          blurredArt += texture2D(uMap, backUv + vec2( b2,   b2)).rgb * 0.09;
          blurredArt += texture2D(uMap, backUv + vec2(-b2,   b2)).rgb * 0.09;
          blurredArt += texture2D(uMap, backUv + vec2( b2,  -b2)).rgb * 0.09;
          blurredArt += texture2D(uMap, backUv + vec2(-b2,  -b2)).rgb * 0.09;

          // Frosted translucent paper diffuse finish
          col = mix(blurredArt * 0.90, paper * 0.95, 0.32);
        }

        // Diffuse light + subtle sheen on the raised parts
        vec3 n = gl_FrontFacing ? vNormal : -vNormal;
        vec3 L = normalize(vec3(-0.35, 0.55, 1.0));
        float diff = clamp(dot(n, L), 0.0, 1.0);
        float shade = 0.78 + 0.26 * diff;
        float sheen = pow(diff, 24.0) * 0.08 * (0.4 + uHover);
        col = col * shade + sheen;

        // Soft edge darkening like a real sheet catching light
        vec2 eg = min(vUv, 1.0 - vUv);
        float edge = smoothstep(0.0, 0.012, min(eg.x, eg.y * uAspect));
        col *= 0.9 + 0.1 * edge;

        // Exponential squared fog
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vViewZ * vViewZ);
        col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    return new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture },
        uTime: { value: 0 },
        uHover: { value: 0 },
        uVelocity: { value: 0 },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) },
        uAspect: { value: aspect },
        uSeed: { value: seed * 1.731 },
        uPaper: { value: this.paperTint },
        uFogColor: { value: this.paperFog.color },
        uFogDensity: { value: this.paperFog.density }
      },
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide
    });
  }

  setupAuraBackground() {
    if (!this.auraCanvas) return;
    this.resizeAura();

    // Thermal aura blobs
    this.auraBlobs = [
      { x: 0.15, y: 0.35, vx: 0.0007, vy: 0.0004, r: 240, color: 'rgba(239, 68, 68, 0.45)' },
      { x: 0.85, y: 0.45, vx: -0.0006, vy: 0.0007, r: 260, color: 'rgba(249, 115, 22, 0.5)' },
      { x: 0.5, y: 0.2, vx: 0.0007, vy: -0.0005, r: 290, color: 'rgba(16, 185, 129, 0.4)' },
      { x: 0.75, y: 0.75, vx: -0.0006, vy: -0.0006, r: 280, color: 'rgba(6, 182, 212, 0.45)' },
      { x: 0.25, y: 0.7, vx: 0.0005, vy: 0.0005, r: 250, color: 'rgba(139, 92, 246, 0.4)' }
    ];
  }

  resizeAura() {
    if (!this.auraCanvas) return;
    this.auraCanvas.width = window.innerWidth;
    this.auraCanvas.height = window.innerHeight;
  }

  renderAura() {
    if (!this.auraCtx || !this.auraCanvas) return;
    const ctx = this.auraCtx;
    const w = this.auraCanvas.width;
    const h = this.auraCanvas.height;

    ctx.clearRect(0, 0, w, h);

    this.auraBlobs.forEach((b) => {
      b.x += b.vx;
      b.y += b.vy;

      if (b.x < 0.05 || b.x > 0.95) b.vx *= -1;
      if (b.y < 0.05 || b.y > 0.95) b.vy *= -1;

      const px = b.x * w;
      const py = b.y * h;

      const grad = ctx.createRadialGradient(px, py, 0, px, py, b.r);
      grad.addColorStop(0, b.color);
      grad.addColorStop(1, 'rgba(7, 7, 9, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, b.r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  bindEvents() {
    window.addEventListener('resize', () => this.onResize());

    // Wheel scroll: continuous helical travel in spiral, or vertical panning in grid
    // Deliberately slowed down and smoothed for a silky, controlled luxury feel
    window.addEventListener('wheel', (e) => {
      if (!this.isActive) return;
      const clampedDelta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 60);
      if (this.layoutMode === 'grid') {
        this.gridPan.targetY += clampedDelta * 0.012;
        this.gridPan.velY += clampedDelta * 0.0025;
      } else {
        this.scrollPos.target += clampedDelta * 0.0016;
        this.scrollPos.vel += clampedDelta * 0.0003;
      }
      this.lastInputTime = performance.now();
    }, { passive: true });

    window.addEventListener('keydown', (e) => {
      if (!this.isActive) return;
      if (this.layoutMode === 'grid') {
        if (e.key === 'ArrowRight') { this.gridPan.targetX -= 2.8; this.gridPan.velX -= 0.35; }
        else if (e.key === 'ArrowLeft') { this.gridPan.targetX += 2.8; this.gridPan.velX += 0.35; }
        else if (e.key === 'ArrowDown') { this.gridPan.targetY += 3.6; this.gridPan.velY += 0.45; }
        else if (e.key === 'ArrowUp') { this.gridPan.targetY -= 3.6; this.gridPan.velY -= 0.45; }
        else return;
      } else {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          this.scrollPos.target = Math.round(this.scrollPos.target) + 1;
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          this.scrollPos.target = Math.round(this.scrollPos.target) - 1;
        } else return;
      }
      this.lastInputTime = performance.now() + 600;
    });

    // Mode Toggle Buttons (Spiral vs Grid vs Spin Intro)
    const modeBtns = document.querySelectorAll('.view-mode-btn[data-mode]');
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = btn.getAttribute('data-mode');
        this.setLayoutMode(mode);
      });
    });

    const spinIntroBtn = document.querySelector('.btn-spin-intro');
    if (spinIntroBtn) {
      spinIntroBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.isActive) return;
        if (this.layoutMode !== 'spiral') {
          this.setLayoutMode('spiral');
        }
        this.triggerFastSpinIntro('random');
      });
    }

    // Pointer events for mouse & touch drag
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.dragDistance = 0;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.lastPointerPos = { x: e.clientX, y: e.clientY };
      this.scrollPos.vel = 0;
      this.orbitRotation.vel = 0;
    });

    window.addEventListener('pointermove', (e) => {
      // Raycaster coordinates
      const rect = dom.getBoundingClientRect();
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (!this.isDragging) return;

      const dx = e.clientX - this.lastPointerPos.x;
      const dy = e.clientY - this.lastPointerPos.y;

      this.dragDistance += Math.hypot(dx, dy);

      if (this.layoutMode === 'grid') {
        const panSpeed = 0.014;
        this.gridPan.targetX += dx * panSpeed;
        this.gridPan.targetY -= dy * panSpeed;
        this.gridPan.velX = dx * panSpeed * 0.25;
        this.gridPan.velY = -dy * panSpeed * 0.25;
      } else {
        const step = -(dx + dy) * 0.0024;
        this.scrollPos.target += step;
        this.scrollPos.vel = step * 0.2;
      }
      this.lastInputTime = performance.now();

      this.lastPointerPos = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;

      // Click detected (minimal drag distance)
      if (this.dragDistance < 12) {
        let targetMesh = this.hoveredMesh;
        if (!targetMesh && e) {
          const rect = dom.getBoundingClientRect();
          const mouse = new THREE.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1
          );
          this.raycaster.setFromCamera(mouse, this.camera);
          const hits = this.raycaster.intersectObjects(this.cardMeshes);
          if (hits.length > 0) targetMesh = hits[0].object;
        }

        if (targetMesh && targetMesh.userData && targetMesh.userData.project) {
          const proj = targetMesh.userData.project;
          if (window.portfolioApp && typeof window.portfolioApp.openModal === 'function') {
            window.portfolioApp.openModal(proj);
          }
        }
      }
    });

    dom.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        this.pointerDownPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    }, { passive: true });
  }

  setLayoutMode(mode) {
    if (mode !== 'spiral' && mode !== 'grid') return;
    this.layoutMode = mode;
    this.targetModeProgress = mode === 'grid' ? 1.0 : 0.0;

    const btns = document.querySelectorAll('.view-mode-btn[data-mode]');
    btns.forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-mode') === mode);
    });

    const hintSpan = document.querySelector('.interaction-hint-text');
    if (hintSpan) {
      if (mode === 'grid') {
        hintSpan.textContent = '[ Drag to pan across grid · Scroll to explore all works ]';
      } else {
        hintSpan.textContent = '[ Drag to rotate · Scroll to travel through spiral ]';
      }
    }

    if (mode === 'grid') {
      this.targetCameraZ = this.baseCameraZ + 2.5;
    } else {
      this.targetCameraZ = this.baseCameraZ;
    }
  }

  onResize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.camera.aspect = width / height;
    this.baseCameraZ = width < 768 ? 31 : 24.5;
    this.targetCameraZ = this.baseCameraZ;
    this.camera.position.z = this.baseCameraZ;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.resizeAura();
  }

  setActive(active) {
    this.isActive = active;
    if (active) {
      this.onResize();
    }
  }

  matchesCategory(proj, category) {
    if (!category || category === 'all') return true;
    const catLower = category.toLowerCase().trim();
    const projCat = (proj.category || '').toLowerCase();
    const tags = (proj.tags || []).map(t => t.toLowerCase());
    return projCat.includes(catLower) || tags.some(t => t.includes(catLower));
  }

  filterCategory(category) {
    if (window.portfolioSound && typeof window.portfolioSound.playMorphSweep === 'function') {
      window.portfolioSound.playMorphSweep();
    }

    const matching = this.projects.filter(p => this.matchesCategory(p, category));
    const M = matching.length;
    if (M === 0) return;

    this.activeFilter = category;
    this.currentFilteredProjects = matching;
    this.filterMorphTime = performance.now();

    // Always restart on the first work, perfectly centered
    this.scrollPos.target = 0;
    this.scrollPos.current = 0;
    this.scrollPos.vel = 0;

    // Populate all 27 helix slots cyclically with matching projects
    this.cardMeshes.forEach((mesh, i) => {
      const proj = matching[i % M];
      mesh.userData.project = proj;
      const tex = this.projectTextures[proj.id];
      if (tex && mesh.material.uniforms.uMap.value !== tex) {
        mesh.material.uniforms.uMap.value = tex;
      }
    });

    // Update top HUD counter badge
    const badgeSpan = document.querySelector('.spiral-counter-badge span');
    if (badgeSpan) {
      if (category === 'all') {
        badgeSpan.textContent = `ARCHIVE // ${this.projects.length} WORKS`;
      } else {
        badgeSpan.textContent = `ARCHIVE // ${M} WORKS (${category.toUpperCase()})`;
      }
    }
  }

  playOutro(onComplete) {
    this.isTransitioning = true;
    this.transitionType = 'outro';
    this.transitionStart = performance.now();
    this.transitionDuration = 420;
    this.outroCallback = onComplete;
    if (window.portfolioSound && typeof window.portfolioSound.playMorphSweep === 'function') {
      window.portfolioSound.playMorphSweep();
    }
  }

  triggerFastSpinIntro(targetStop = 'random') {
    const N = this.cardMeshes.length;
    if (N === 0) return;

    this.isSpinIntro = true;
    this.spinStartTime = performance.now();
    this.spinDuration = 2400; // 2.4s cinematic deceleration

    // Determine target stop: 'middle' is center card 0, 'random' is a surprise card
    let targetIndex = 0;
    if (targetStop === 'middle') {
      targetIndex = 0;
    } else {
      targetIndex = Math.floor(Math.random() * N);
    }
    this.spinTargetIndex = targetIndex;

    // High velocity revolutions: spin 16 to 24 card cycles forward
    const baseRevolutions = 18 + Math.floor(Math.random() * 6);
    this.spinStartPos = this.scrollPos.current;

    // Align landing position so (landingPos % N) exactly matches targetIndex
    const currentNorm = ((((Math.round(this.spinStartPos) % N) + N) % N));
    const stepDiff = ((targetIndex - currentNorm) % N + N) % N;
    this.spinTargetPos = Math.round(this.spinStartPos) + baseRevolutions + stepDiff;
    this.spinTotalDistance = this.spinTargetPos - this.spinStartPos;

    // Pull camera out slightly for dynamic high-speed rush
    if (this.camera) {
      this.targetCameraZ = (this.isMobile ? 38.0 : 33.0);
    }

    // Play aerodynamic spin sound
    if (window.portfolioSound && typeof window.portfolioSound.playSpinSweep === 'function') {
      window.portfolioSound.playSpinSweep(2.2);
    }

    if (window.portfolioApp && typeof window.portfolioApp.showToast === 'function') {
      window.portfolioApp.showToast('✦ Fast Kinetic Spin — Decelerating to Exhibition...');
    }
  }

  playIntro() {
    this.isTransitioning = true;
    this.transitionType = 'intro';
    this.transitionStart = performance.now();
    this.transitionDuration = 550;
    this.outroCallback = null;

    // Ensure we start in the 3D spiral layout for the spatial intro
    this.setLayoutMode('spiral');

    // Trigger fast kinetic spin right from the very beginning
    this.triggerFastSpinIntro('random');
  }

  render() {
    requestAnimationFrame(() => this.render());

    if (this.isSpinIntro) {
      const nowMs = performance.now();
      const elapsed = nowMs - this.spinStartTime;
      const t = Math.min(1.0, elapsed / this.spinDuration);

      // Quintic ease-out deceleration curve: blazing fast at start -> smooth, gradual slowdown -> gentle stop
      const easeOut = 1 - Math.pow(1 - t, 4.8);
      const nextPos = this.spinStartPos + this.spinTotalDistance * easeOut;

      // Realistic aerodynamic velocity for card shader flutter
      const instantVel = nextPos - this.scrollPos.current;
      this.scrollPos.vel = instantVel * 0.4;
      this.scrollPos.current = nextPos;
      this.scrollPos.target = nextPos;

      // Camera smoothly glides back to normal distance as it approaches the landing point
      if (t > 0.55 && this.camera) {
        this.targetCameraZ = this.baseCameraZ || (this.isMobile ? 31.0 : 24.5);
      }

      if (t >= 1.0) {
        this.isSpinIntro = false;
        this.scrollPos.target = Math.round(this.spinTargetPos);
        this.scrollPos.current = this.scrollPos.target;
        this.scrollPos.vel = 0;
        this.lastInputTime = performance.now(); // reset timer for smooth slow ambient drift

        // Tactile snap lock audio feedback on arrival
        if (window.portfolioSound && typeof window.portfolioSound.playSnapLock === 'function') {
          window.portfolioSound.playSnapLock();
        }

        const N = this.cardMeshes.length;
        const landedMesh = this.cardMeshes[this.spinTargetIndex % N];
        if (landedMesh && landedMesh.userData.project && window.portfolioApp) {
          window.portfolioApp.showToast(`✦ Landed on: ${landedMesh.userData.project.title}`);
        }
      }
    } else {
      // Continuous silky inertia lerping (slower decay, buttery glide)
      this.scrollPos.target += this.scrollPos.vel;
      this.scrollPos.vel *= 0.92;

      // Gentle magnetic snap once scroll settles so one card is perfectly centered
      if (!this.isDragging && Math.abs(this.scrollPos.vel) < 0.0025 &&
          performance.now() - this.lastInputTime > 260 &&
          performance.now() - this.lastInputTime < 1600) {
        this.scrollPos.vel = 0;
        this.scrollPos.target = Math.round(this.scrollPos.target);
      }

      // Smooth and slow continuous ambient movement
      // "Then, it should continue it's movement but this time it will like smooth and slow."
      if (!this.isDragging && performance.now() - this.lastInputTime > 1600) {
        if (this.layoutMode === 'spiral') {
          this.scrollPos.target += this.ambientDriftSpeed;
        } else {
          this.gridPan.targetY += this.ambientDriftSpeed * 2.2;
        }
      }

      // Heavy luxury damping factor for buttery fluid easing
      this.scrollPos.current += (this.scrollPos.target - this.scrollPos.current) * 0.055;
    }

    // Smooth camera Z depth lerp
    if (this.camera && this.targetCameraZ) {
      this.camera.position.z += (this.targetCameraZ - this.camera.position.z) * 0.08;
    }

    const N = this.cardMeshes.length;
    const radius = this.helixRadius || 12.0;
    const verticalStep = this.verticalStep || 1.15;
    const angleStep = this.angleStep || 0.355;
    const totalLoopHeight = this.totalLoopHeight || (N * verticalStep);
    const halfLoopHeight = totalLoopHeight / 2;

    // Filter morph pulse calculation
    let morphScale = 1.0;
    if (this.filterMorphTime > 0) {
      const morphElapsed = performance.now() - this.filterMorphTime;
      if (morphElapsed < 360) {
        const t = morphElapsed / 360;
        morphScale = 1.0 - Math.sin(t * Math.PI) * 0.18;
      } else {
        this.filterMorphTime = 0;
      }
    }

    // Intro / Outro Transition calculation
    let transitionProgress = 1;
    let isIntro = false;
    let isOutro = false;

    if (this.isTransitioning) {
      const elapsed = performance.now() - this.transitionStart;
      transitionProgress = Math.min(1, elapsed / this.transitionDuration);
      if (this.transitionType === 'intro') {
        isIntro = true;
        if (transitionProgress >= 1) this.isTransitioning = false;
      } else if (this.transitionType === 'outro') {
        isOutro = true;
        if (transitionProgress >= 1) {
          this.isTransitioning = false;
          if (typeof this.outroCallback === 'function') {
            const cb = this.outroCallback;
            this.outroCallback = null;
            cb();
          }
        }
      }
    }

    // MATHEMATICAL CONTINUOUS INFINITE WRAPPING ALGORITHM & 3D GRID MORPH
    const now = performance.now() * 0.001;

    // Smooth physics velocity for aerodynamic bowing, flutter ripples, and tilt
    if (this.physicsVel === undefined) this.physicsVel = 0;
    this.physicsVel += (this.scrollPos.vel - this.physicsVel) * 0.22;

    // Ease layout mode progress (0 = spiral, 1 = grid)
    this.modeProgress += (this.targetModeProgress - this.modeProgress) * 0.085;
    const modeT = this.modeProgress;
    const smoothModeT = modeT * modeT * (3.0 - 2.0 * modeT); // cubic smoothstep

    // Grid coordinates parameters
    const winWidth = this.container.clientWidth || window.innerWidth;
    const gridCols = winWidth < 768 ? 3 : (winWidth < 1200 ? 4 : 5);
    const totalRows = Math.ceil(N / gridCols);
    const gridGapX = 4.8;
    const gridGapY = 6.2;

    // Apply grid momentum & clamping
    this.gridPan.targetX += this.gridPan.velX;
    this.gridPan.targetY += this.gridPan.velY;
    this.gridPan.velX *= 0.91;
    this.gridPan.velY *= 0.91;

    const maxPanX = Math.max(0, ((gridCols - 1) / 2) * gridGapX + 2.0);
    const maxPanY = Math.max(0, ((totalRows - 1) / 2) * gridGapY + 2.0);

    this.gridPan.targetX = Math.max(-maxPanX, Math.min(maxPanX, this.gridPan.targetX));
    this.gridPan.targetY = Math.max(-maxPanY, Math.min(maxPanY, this.gridPan.targetY));

    this.gridPan.x += (this.gridPan.targetX - this.gridPan.x) * 0.065;
    this.gridPan.y += (this.gridPan.targetY - this.gridPan.y) * 0.065;

    this.cardMeshes.forEach((mesh, k) => {
      const group = mesh.parent;

      // Paper morph state: ease hover in/out and follow the cursor across the sheet
      const u = mesh.material.uniforms;
      const isHovered = this.hoveredMesh === mesh;
      group.userData.hover += ((isHovered ? 1 : 0) - group.userData.hover) * 0.09;
      u.uHover.value = group.userData.hover;
      
      const activePhysicsVel = smoothModeT > 0.5 ? (-this.gridPan.velY * 0.12) : this.physicsVel;
      u.uVelocity.value = activePhysicsVel;
      u.uMouse.value.lerp(group.userData.mouse, 0.14);
      u.uTime.value = now;

      // --- 1. Helical Spiral Coordinates ---
      const r = ((((k - this.scrollPos.current + N / 2) % N) + N) % N) - N / 2;
      const angle = r * angleStep;
      const spiralX = radius * Math.sin(angle);
      const spiralZ = radius * Math.cos(angle);
      const spiralY = -r * verticalStep;

      this.dummySpiral.position.set(spiralX, spiralY, spiralZ);
      this.dummySpiral.lookAt(0, spiralY, 0);
      this.dummySpiral.rotateY(Math.PI);
      this.dummySpiral.rotateX(this.physicsVel * 0.35);
      this.dummySpiral.rotateZ(Math.sin(k * 1.8) * 0.05 + this.physicsVel * 0.22);

      // --- 2. 3D Curved Grid Coordinates ---
      const col = k % gridCols;
      const row = Math.floor(k / gridCols);
      const rawGx = (col - (gridCols - 1) / 2) * gridGapX + this.gridPan.x;
      const rawGy = - (row - (totalRows - 1) / 2) * gridGapY + this.gridPan.y;

      const curveRadius = 26.0;
      const theta = rawGx / curveRadius;
      const gridX = curveRadius * Math.sin(theta);
      const gridZ = curveRadius * (Math.cos(theta) - 1.0) + (group.userData.hover * 1.2);
      const gridY = rawGy;

      this.dummyGrid.position.set(gridX, gridY, gridZ);
      this.dummyGrid.rotation.set(-rawGy * 0.015, theta, -this.gridPan.velX * 0.25);

      // --- 3. Seamless Interpolation between Spiral and Grid ---
      const finalX = (1.0 - smoothModeT) * spiralX + smoothModeT * gridX;
      const finalY = (1.0 - smoothModeT) * spiralY + smoothModeT * gridY;
      const finalZ = (1.0 - smoothModeT) * spiralZ + smoothModeT * gridZ;

      if (smoothModeT < 0.001) {
        group.quaternion.copy(this.dummySpiral.quaternion);
      } else if (smoothModeT > 0.999) {
        group.quaternion.copy(this.dummyGrid.quaternion);
      } else {
        group.quaternion.copy(this.dummySpiral.quaternion).slerp(this.dummyGrid.quaternion, smoothModeT);
      }

      // Apply positions and animations
      if (isOutro) {
        const easeIn = transitionProgress * transitionProgress;
        const scaleMult = Math.max(0.01, 1 - easeIn);
        group.scale.set(scaleMult, scaleMult, scaleMult);
        group.position.set(finalX * (1 - easeIn * 0.7), finalY * (1 - easeIn * 0.7), finalZ * (1 - easeIn * 0.7));
      } else if (isIntro) {
        const easeOut = 1 - Math.pow(1 - transitionProgress, 3);
        const hoverScale = 1.0 + group.userData.hover * 0.03;
        const s = easeOut * hoverScale;
        group.scale.set(s, s, s);
        group.position.set(finalX * easeOut, finalY * easeOut, finalZ * easeOut);
      } else {
        group.position.set(finalX, finalY, finalZ);
        const hoverScale = 1.0 + group.userData.hover * 0.04;
        const s = hoverScale * morphScale;
        group.scale.set(s, s, s);
      }
    });

    // Raycast for hover state & cursor pills on active visible cards
    if (this.isActive && !this.isDragging && !this.isTransitioning) {
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const intersects = this.raycaster.intersectObjects(this.cardMeshes);

      if (intersects.length > 0) {
        const hit = intersects[0].object;
        if (intersects[0].uv) {
          hit.parent.userData.mouse.copy(intersects[0].uv);
        }
        if (this.hoveredMesh !== hit) {
          if (this.hoveredMesh) {
            this.hoveredMesh.parent.userData.hoverScale = 1;
          }
          this.hoveredMesh = hit;
          this.hoveredMesh.parent.userData.hoverScale = 1.08;

          // Update cursor badge
          if (window.portfolioCursor && hit.userData.project) {
            window.portfolioCursor.setPill(hit.userData.project.title, 'paper');
          }
        }
      } else {
        if (this.hoveredMesh) {
          this.hoveredMesh.parent.userData.hoverScale = 1;
          this.hoveredMesh = null;
          if (window.portfolioCursor) {
            window.portfolioCursor.resetPill();
          }
        }
      }
    }

    this.renderAura();
    this.renderer.render(this.scene, this.camera);
  }

  setTheme(theme) {
    const isDark = theme === 'dark';
    if (this.shadowMat) {
      this.shadowMat.opacity = isDark ? 0.55 : 0.32;
    }
    if (this.paperTint) {
      this.paperTint.setHex(isDark ? 0xe9e5dc : 0xfbf9f4);
    }
    if (this.paperFog) {
      this.paperFog.color.setHex(isDark ? 0x070709 : 0xf5f5f8);
    }
    if (this.scene && this.scene.fog) {
      this.scene.fog.color.setHex(isDark ? 0x070709 : 0xf5f5f8);
    }
    if (this.auraCanvas) {
      this.auraCanvas.style.opacity = isDark ? '0.65' : '0.45';
    }
  }
}

window.SpiralHelixGallery = SpiralHelixGallery;
