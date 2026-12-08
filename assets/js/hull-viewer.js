/* ==========================================================================
   Marines — Interactive 3D Hull Fouling Visualization Viewer
   Modular, container-responsive Three.js component with:
   - Lazy Three.js loading & off-screen render pausing (IntersectionObserver)
   - Desktop orbit/hover + Mobile touch-lock, pinch-to-zoom & tap-to-inspect
   - Smooth camera focus on hull zones, X-Ray, Draft & Hull Transparency
   - Fullscreen API with iOS Safari full-viewport fallback
   - Reduced-motion support & GPU resource disposal
   ========================================================================== */

(function () {
  'use strict';

  var THREE_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';

  // Exact biofouling classification spec
  function classify(thickness, density) {
    if (thickness < 5) return density < 0.50 ? 'Clean' : 'Light';
    if (thickness < 10) return density < 0.30 ? 'Clean' : 'Light';
    if (thickness <= 20) {
      if (density <= 0.35) return 'Light';
      if (density <= 0.87) return 'Moderate';
      return 'Heavy';
    }
    if (thickness < 35) {
      if (density <= 0.30) return 'Light';
      if (density <= 0.65) return 'Moderate';
      return 'Heavy';
    }
    if (density <= 0.15) return 'Light';
    if (density <= 0.65) return 'Moderate';
    return 'Heavy';
  }

  var CLASS_HEX = {
    Clean: '#00e5a0',
    Light: '#aeea00',
    Moderate: '#ff8f00',
    Heavy: '#ff2222',
  };

  var SPEED_LOSS = {
    Heavy: '−12%',
    Moderate: '−6%',
    Light: '−2%',
    Clean: '0%',
  };

  // Hull zone dataset with camera focus angles & 3D anchor coordinates
  var ZONES = [
    { id: 'flat_bottom', name: 'Flat Bottom', thickness: 38, density: 0.81, region: 'keel', focus: { theta: 0.32, phi: 2.05, radius: 24 }, anchor: [0, -1.65, 0] },
    { id: 'stbd_bilge', name: 'Stbd Bilge Keel', thickness: 29, density: 0.72, region: 'bilge_s', focus: { theta: 0.18, phi: 1.65, radius: 24 }, anchor: [-1.5, -1.05, 3.35] },
    { id: 'port_bilge', name: 'Port Bilge Keel', thickness: 31, density: 0.69, region: 'bilge_p', focus: { theta: Math.PI - 0.18, phi: 1.65, radius: 24 }, anchor: [-1.5, -1.05, -3.35] },
    { id: 'bow_bulb', name: 'Bow Bulb', thickness: 42, density: 0.88, region: 'bow', focus: { theta: -1.12, phi: 1.62, radius: 22 }, anchor: [-10.0, -0.95, 0.35] },
    { id: 'stern_bottom', name: 'Stern Underwater', thickness: 35, density: 0.76, region: 'stern', focus: { theta: 1.18, phi: 1.65, radius: 24 }, anchor: [9.6, -0.95, 0.7] },
    { id: 'propeller', name: 'Propeller', thickness: 22, density: 0.90, region: 'prop', focus: { theta: 1.32, phi: 1.68, radius: 19 }, anchor: [11.3, -0.72, 0] },
    { id: 'rudder', name: 'Rudder', thickness: 19, density: 0.61, region: 'rudder', focus: { theta: 1.42, phi: 1.52, radius: 20 }, anchor: [12.4, -0.69, 0] },
    { id: 'port_seachest', name: 'Port Sea Chest', thickness: 48, density: 0.97, region: 'sc_p', focus: { theta: 0.08, phi: 1.56, radius: 19 }, anchor: [0.5, -0.75, 3.58] },
    { id: 'stbd_seachest', name: 'Stbd Sea Chest', thickness: 44, density: 0.94, region: 'sc_s', focus: { theta: Math.PI - 0.08, phi: 1.56, radius: 19 }, anchor: [0.5, -0.75, -3.58] },
    { id: 'boot_top', name: 'Boot Top Band', thickness: 8, density: 0.45, region: 'waterline', focus: { theta: 0.42, phi: 1.18, radius: 26 }, anchor: [-1.2, -0.25, 3.55] },
    { id: 'bow_top', name: 'Bow Topsides', thickness: 3, density: 0.12, region: 'above', focus: { theta: -0.95, phi: 0.72, radius: 26 }, anchor: [-8.2, 0.65, 2.5] },
    { id: 'mid_top', name: 'Midship Topsides', thickness: 2, density: 0.08, region: 'above', focus: { theta: 0.35, phi: 0.68, radius: 28 }, anchor: [0, 0.75, 3.55] },
  ];

  var VIEW_PRESETS = {
    // Default start view: broadside, camera just above the waterline
    overview: { theta: 0.12, phi: 1.34, radius: 35 },
    under: { theta: 0.28, phi: 2.02, radius: 26 },
    bow: { theta: -1.12, phi: 1.5, radius: 22 },
    stern: { theta: 1.18, phi: 1.32, radius: 25 },
  };

  var PHI_MIN = 0.08;
  var PHI_MAX = 2.32;

  ZONES.forEach(function (z) {
    z.cls = classify(z.thickness, z.density);
  });

  function findZone(id) {
    for (var i = 0; i < ZONES.length; i++) {
      if (ZONES[i].id === id) return ZONES[i];
    }
    return ZONES[0];
  }

  function loadThreeJS(callback) {
    if (window.THREE) {
      callback(null);
      return;
    }
    var existing = document.querySelector('script[data-three-cdn]');
    if (existing) {
      existing.addEventListener('load', function () { callback(null); });
      existing.addEventListener('error', function () { callback(new Error('Failed to load Three.js')); });
      return;
    }
    var script = document.createElement('script');
    script.src = THREE_CDN;
    script.async = true;
    script.setAttribute('data-three-cdn', 'true');
    script.onload = function () { callback(null); };
    script.onerror = function () { callback(new Error('Failed to load Three.js')); };
    document.head.appendChild(script);
  }

  function initHullViewer(root) {
    if (!root || root.dataset.initialized === 'true') return;
    root.dataset.initialized = 'true';

    var stage = root.querySelector('[data-hull-stage]');
    var canvas = root.querySelector('[data-hull-canvas]');
    var loader = root.querySelector('[data-hull-loader]');
    var tooltip = root.querySelector('[data-hull-tooltip]');
    var toast = root.querySelector('[data-hull-toast]');
    var zoneContent = root.querySelector('[data-zone-content]');
    var zoneChips = root.querySelectorAll('[data-zone-select]');

    // Controls
    var draftInput = root.querySelector('[data-ctrl="draft"]');
    var draftNum = root.querySelector('[data-num="draft"]');
    var transparencyInput = root.querySelector('[data-ctrl="transparency"]');
    var transparencyNum = root.querySelector('[data-num="transparency"]');

    var btnXray = root.querySelectorAll('[data-action="xray"]');
    var presetBtns = root.querySelectorAll('[data-view-preset]');
    var btnFullscreen = root.querySelector('[data-action="fullscreen"]');
    var btnZoomIn = root.querySelector('[data-action="zoom-in"]');
    var btnZoomOut = root.querySelector('[data-action="zoom-out"]');
    var touchGate = root.querySelector('[data-touch-gate]');
    var touchLockBtn = root.querySelector('[data-action="lock-touch"]');
    var wheelHint = root.querySelector('[data-wheel-hint]');

    // Tabs (mobile/tablet dock)
    var tabs = root.querySelectorAll('[data-dock-tab]');
    var panels = root.querySelectorAll('[data-dock-panel]');

    var prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var isTouchDevice = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

    // Mobile/tablet dock tabs
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var targetName = tab.getAttribute('data-dock-tab');
        tabs.forEach(function (t) {
          var active = t.getAttribute('data-dock-tab') === targetName;
          t.setAttribute('aria-selected', String(active));
          t.classList.toggle('is-active', active);
        });
        panels.forEach(function (p) {
          var active = p.getAttribute('data-dock-panel') === targetName;
          p.classList.toggle('is-active', active);
        });
      });
    });

    // Touch interaction gate (prevents scroll trapping on embedded mobile view)
    var hasTouchGate = Boolean(touchGate);
    var touchInteractive = !isTouchDevice || !hasTouchGate;
    function setTouchInteractive(enabled) {
      touchInteractive = enabled;
      stage.classList.toggle('is-touch-active', enabled);
      if (touchGate) touchGate.hidden = enabled;
      if (touchLockBtn) touchLockBtn.hidden = !enabled || !isTouchDevice || !hasTouchGate;
    }

    if (isTouchDevice && hasTouchGate) {
      setTouchInteractive(false);
    } else {
      setTouchInteractive(true);
    }

    if (touchGate) {
      touchGate.addEventListener('click', function () {
        setTouchInteractive(true);
      });
    }
    if (touchLockBtn) {
      touchLockBtn.addEventListener('click', function () {
        setTouchInteractive(false);
      });
    }

    // Zone inspector renderer
    var zoneNote = root.querySelector('[data-zone-note]');
    var pinStatus = root.querySelector('[data-pin-status]');
    var btnReleasePin = root.querySelector('[data-action="release-pin"]');
    var isHoverDevice = !(window.matchMedia && window.matchMedia('(hover: none)').matches);
    var toastTimer = null;
    var previewZoneId = null; // zone shown as a transient hover preview (null = empty or pinned)

    function syncZoneChips(zoneId) {
      zoneChips.forEach(function (chip) {
        var match = zoneId !== null && chip.getAttribute('data-zone-select') === zoneId;
        chip.classList.toggle('is-active', match);
        chip.setAttribute('aria-pressed', String(match));
      });
    }

    function syncPinHeader(isPinned) {
      if (pinStatus) pinStatus.hidden = !isPinned;
      if (zoneNote) zoneNote.hidden = isPinned;
    }

    // Zone details. opts.preview = transient hover preview (nothing pinned yet)
    function renderZoneDetails(zone, opts) {
      if (!zone || !zoneContent) return;
      var preview = Boolean(opts && opts.preview);
      var hex = CLASS_HEX[zone.cls] || '#00e5a0';
      var densityPct = Math.round(zone.density * 100);
      var speedLoss = SPEED_LOSS[zone.cls] || '0%';

      zoneContent.innerHTML =
        '<div class="hv-inspector__top">' +
          '<div>' +
            '<div class="hv-inspector__eyebrow">' + (preview ? 'Hover Preview' : 'Pinned Hull Zone') + '</div>' +
            '<div class="hv-inspector__name">' + zone.name + '</div>' +
          '</div>' +
          '<span class="hv-sev-badge" style="background:' + hex + '1f;color:' + hex + ';border-color:' + hex + '55;">' + zone.cls + '</span>' +
        '</div>' +
        '<div class="hv-metrics">' +
          '<div class="hv-metric">' +
            '<span class="hv-metric__lbl">Thickness</span>' +
            '<span class="hv-metric__val">' + zone.thickness + ' mm</span>' +
          '</div>' +
          '<div class="hv-metric">' +
            '<span class="hv-metric__lbl">Density</span>' +
            '<span class="hv-metric__val">' + densityPct + '%</span>' +
          '</div>' +
          '<div class="hv-metric">' +
            '<span class="hv-metric__lbl">Est. Speed Loss</span>' +
            '<span class="hv-metric__val" style="color:' + hex + ';">' + speedLoss + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="hv-bar-track" role="progressbar" aria-label="Fouling density" aria-valuenow="' + densityPct + '" aria-valuemin="0" aria-valuemax="100">' +
          '<div class="hv-bar-fill" style="width:' + densityPct + '%;background:' + hex + ';"></div>' +
        '</div>' +
        (preview ? '<p class="hv-inspector__hint">Click to pin</p>' : '');
    }

    function renderEmptyInspector() {
      previewZoneId = null;
      if (!zoneContent) return;
      zoneContent.innerHTML =
        '<p class="hv-inspector__empty">' +
          (isHoverDevice ? 'Hover to preview · Click a zone to pin it' : 'Tap a zone to inspect it') +
        '</p>';
    }

    // One-off announcement through the toast (its aria-live region)
    function announce(html) {
      if (!toast) return;
      toast.innerHTML = html;
      toast.classList.add('is-visible');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toast.classList.remove('is-visible');
      }, 3200);
    }

    function zoneSummaryHtml(zone) {
      var hex = CLASS_HEX[zone.cls] || '#00e5a0';
      return '<span class="hv-toast__dot" style="background:' + hex + ';"></span>' +
        '<strong>' + zone.name + '</strong>' +
        '<span>' + zone.thickness + ' mm · ' + Math.round(zone.density * 100) + '% · ' + zone.cls + '</span>';
    }

    // Empty state until the user pins a zone
    renderEmptyInspector();
    syncZoneChips(null);
    syncPinHeader(false);

    // Fullscreen toggle (Native API + CSS Fullscreen Fallback for iOS Safari)
    var isCssFullscreen = false;

    function isFullscreenActive() {
      return Boolean(document.fullscreenElement === root || document.webkitFullscreenElement === root || isCssFullscreen);
    }

    function syncFullscreenUI() {
      var active = isFullscreenActive();
      root.classList.toggle('is-fullscreen', active);
      document.documentElement.classList.toggle('hull-fs-lock', active);
      if (btnFullscreen) {
        btnFullscreen.setAttribute('aria-pressed', String(active));
        btnFullscreen.setAttribute('aria-label', active ? 'Exit fullscreen' : 'View in fullscreen');
        var labelEl = btnFullscreen.querySelector('[data-fs-label]');
        if (labelEl) labelEl.textContent = active ? 'Exit' : 'Fullscreen';
      }
      if (active && isTouchDevice) {
        setTouchInteractive(true);
      }
    }

    function toggleFullscreen() {
      if (isFullscreenActive()) {
        if (document.fullscreenElement === root && document.exitFullscreen) {
          document.exitFullscreen().catch(function () {});
        } else if (document.webkitFullscreenElement === root && document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
        isCssFullscreen = false;
        syncFullscreenUI();
      } else {
        if (root.requestFullscreen) {
          root.requestFullscreen().catch(function () {
            isCssFullscreen = true;
            syncFullscreenUI();
          });
        } else if (root.webkitRequestFullscreen) {
          try {
            root.webkitRequestFullscreen();
          } catch (e) {
            isCssFullscreen = true;
            syncFullscreenUI();
          }
        } else {
          isCssFullscreen = true;
          syncFullscreenUI();
        }
      }
    }

    if (btnFullscreen) {
      btnFullscreen.addEventListener('click', toggleFullscreen);
    }
    document.addEventListener('fullscreenchange', syncFullscreenUI);
    document.addEventListener('webkitfullscreenchange', syncFullscreenUI);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isCssFullscreen) {
        isCssFullscreen = false;
        syncFullscreenUI();
      }
    });

    // Load Three.js and build 3D scene
    loadThreeJS(function (err) {
      if (err || !window.THREE) {
        if (loader) {
          loader.innerHTML = '<div class="hv-fallback">3D WebGL preview could not load. Please check your connection or <a href="./vessel-3d-fouling.html">open the standalone viewer</a>.</div>';
        }
        return;
      }

      var THREE = window.THREE;

      var CLASS_COLOR = {
        Clean: new THREE.Color(0x00e5a0),
        Light: new THREE.Color(0xaeea00),
        Moderate: new THREE.Color(0xff8f00),
        Heavy: new THREE.Color(0xff2222),
      };

      var renderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
      } catch (e) {
        if (loader) {
          loader.innerHTML = '<div class="hv-fallback">WebGL is unavailable in this browser. View zone telemetry below.</div>';
        }
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.setClearColor(0x05080f);

      var scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0x05080f, 0.017);

      var camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 300);

      // Lighting
      scene.add(new THREE.AmbientLight(0x1a2a40, 1.05));
      var sun = new THREE.DirectionalLight(0xffeedd, 2.0);
      sun.position.set(12, 20, 10);
      sun.castShadow = true;
      scene.add(sun);

      var fill = new THREE.DirectionalLight(0x003366, 0.65);
      fill.position.set(-10, 4, -8);
      scene.add(fill);

      var rim = new THREE.PointLight(0x00c8ff, 0.85, 80);
      rim.position.set(-15, -3, -10);
      scene.add(rim);

      var underLight = new THREE.PointLight(0x0066aa, 0.55, 40);
      underLight.position.set(0, -6, 0);
      scene.add(underLight);

      // Vessel state
      var vessel = new THREE.Group();
      scene.add(vessel);

      var L = 22, B = 3.6, D = 3.0;
      var draftFraction = 0.50;
      var hullOpacity = 1.0;
      var xrayMode = false;
      // X-Ray is a shortcut that sets hull transparency to this value (%)
      var XRAY_TRANSPARENCY = 65;
      var transparencyBeforeXray = null;
      var hullMesh = null;
      var pickableObjects = [];

      function disposeObject(obj) {
        if (obj.children) {
          for (var i = obj.children.length - 1; i >= 0; i--) {
            disposeObject(obj.children[i]);
          }
        }
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach(function (m) { m.dispose(); });
          } else {
            obj.material.dispose();
          }
        }
      }

      function hullProfile(t, u) {
        var beamFac;
        if (t < 0.08) beamFac = Math.pow(t / 0.08, 0.55);
        else if (t > 0.87) beamFac = Math.pow((1 - t) / 0.13, 0.65);
        else beamFac = 1.0;

        var hw = B * beamFac;
        var keel = -D * 0.55;
        var deck = D * 0.45;
        var y, z;

        if (u <= 0.5) {
          var bu = u * 2;
          if (bu < 0.32) {
            y = keel + bu * 0.25;
            z = hw * bu * 3.0;
          } else {
            var bq = (bu - 0.32) / 0.68;
            y = keel + 0.08 + Math.sin(bq * Math.PI * 0.5) * hw * 0.55;
            z = hw * (0.96 - Math.cos(bq * Math.PI * 0.5) * 0.04);
          }
        } else {
          var su = (u - 0.5) * 2;
          var base = keel + 0.08 + hw * 0.55;
          y = base + su * (deck - base);
          z = hw * (1.0 - su * 0.04);
        }

        if (t < 0.12) {
          var bt = t / 0.12;
          y = y * (0.5 + bt * 0.5) + keel * (0.5 - bt * 0.5) * (u < 0.5 ? 1 : 0);
        }

        return { y: y, z: z };
      }

      function buildPropeller() {
        var zone = findZone('propeller');
        var propMat = new THREE.MeshStandardMaterial({ color: CLASS_COLOR[zone.cls], roughness: 0.55, metalness: 0.4 });
        var propG = new THREE.Group();
        // Stern is at +X (superstructure and funnel are there); place the propeller just aft of the hull end
        propG.position.set(L * 0.5 + 0.3, -D * 0.24, 0);
        propG.userData = { zone: zone, type: 'zone' };

        // Propeller dimensions (shaft axis = X, blades spin in the YZ plane)
        var BLADE_COUNT = 4;
        var BLADE_ROOT = 0.16;      // radial start of the blade (inside the hub)
        var BLADE_TIP = 1.0;        // propeller radius
        var BLADE_PITCH = 0.55;     // blade twist angle in radians
        var BLADE_THICKNESS = 0.04;
        var s = BLADE_TIP;

        // Blade outline in 2D: x = radial distance, y = chord (width).
        // Narrow at the root, widest around mid-span, rounded and slightly skewed tip.
        var outline = new THREE.Shape();
        outline.moveTo(BLADE_ROOT, -0.11);
        outline.bezierCurveTo(0.42 * s, -0.30 * s, 0.86 * s, -0.27 * s, BLADE_TIP, -0.02 * s);
        outline.bezierCurveTo(1.03 * s, 0.09 * s, 0.80 * s, 0.27 * s, 0.50 * s, 0.25 * s);
        outline.bezierCurveTo(0.32 * s, 0.24 * s, 0.22 * s, 0.15 * s, BLADE_ROOT, 0.11);

        var bladeGeo = new THREE.ExtrudeGeometry(outline, {
          depth: BLADE_THICKNESS,
          curveSegments: 24,
          bevelEnabled: true,
          bevelThickness: 0.012,
          bevelSize: 0.012,
          bevelSegments: 2
        });
        bladeGeo.translate(0, 0, -BLADE_THICKNESS / 2);
        // Remap axes: shape X -> world Y (radial), shape Y -> world Z (chord), extrusion Z -> world X (thickness along shaft)
        bladeGeo.applyMatrix4(new THREE.Matrix4().set(
          0, 0, 1, 0,
          1, 0, 0, 0,
          0, 1, 0, 0,
          0, 0, 0, 1
        ));
        bladeGeo.computeVertexNormals();

        for (var b = 0; b < BLADE_COUNT; b++) {
          var blade = new THREE.Mesh(bladeGeo, propMat);
          // Euler XYZ: twist around the radial axis (pitch) first, then spin into place around the shaft
          blade.rotation.set((b / BLADE_COUNT) * Math.PI * 2, BLADE_PITCH, 0);
          propG.add(blade);
        }

        // Hub (boss): tapered cylinder along the shaft axis
        var hubGeo = new THREE.CylinderGeometry(0.17, 0.24, 0.5, 24);
        hubGeo.rotateZ(-Math.PI / 2);
        propG.add(new THREE.Mesh(hubGeo, propMat));

        // Hub cap: cone pointing aft (towards +X, away from the hull)
        var capGeo = new THREE.ConeGeometry(0.17, 0.28, 24);
        capGeo.rotateZ(-Math.PI / 2);
        capGeo.translate(0.39, 0, 0);
        propG.add(new THREE.Mesh(capGeo, propMat));

        vessel.add(propG);
        propG.children.forEach(function (child) {
          child.userData = propG.userData;
          pickableObjects.push(child);
        });
        vessel.userData.propG = propG;
      }

      function buildRudder() {
        var zone = findZone('rudder');
        var rudMat = new THREE.MeshStandardMaterial({ color: CLASS_COLOR[zone.cls], roughness: 0.7 });
        // Rudder: long along the ship (X), tall (Y), thin sideways (Z); sits aft of the propeller
        var rud = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.0, 0.18), rudMat);
        rud.position.set(L * 0.5 + 1.4, -D * 0.23, 0);
        rud.userData = { zone: zone, type: 'zone' };
        vessel.add(rud);
        pickableObjects.push(rud);
      }

      function buildSeaChests() {
        var scData = [
          { id: 'port_seachest', x: 0.5, side: 1 },
          { id: 'stbd_seachest', x: 0.5, side: -1 },
        ];
        var gMat = new THREE.MeshStandardMaterial({ color: 0x111111 });

        scData.forEach(function (sc) {
          var zone = findZone(sc.id);
          var mat = new THREE.MeshStandardMaterial({ color: CLASS_COLOR[zone.cls], roughness: 0.85 });
          var mesh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.65, 0.22), mat);
          mesh.position.set(sc.x, -D * 0.25, sc.side * B * 0.97);
          mesh.userData = { zone: zone, type: 'zone' };
          vessel.add(mesh);
          pickableObjects.push(mesh);

          for (var g = -2; g <= 2; g++) {
            var gl = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.25), gMat);
            gl.position.set(sc.x, -D * 0.25 + g * 0.1, sc.side * B * 0.98 + sc.side * 0.02);
            vessel.add(gl);
          }
        });
      }

      function addWaterlineMarker(y) {
        var tickGeo = new THREE.BoxGeometry(0.05, 0.35, 0.05);
        var tickMat = new THREE.MeshStandardMaterial({ color: 0x00c8ff, emissive: 0x00c8ff, emissiveIntensity: 0.5 });
        for (var i = -10; i <= 10; i++) {
          var tick = new THREE.Mesh(tickGeo, tickMat);
          tick.position.set(i * L / 22, y, B * 1.1);
          vessel.add(tick);
        }
      }

      function buildVessel() {
        while (vessel.children.length) {
          var child = vessel.children[0];
          vessel.remove(child);
          disposeObject(child);
        }
        pickableObjects.length = 0;

        var LON_SEG = 108, RING_SEG = 26;
        var verts = [], colors = [], normals = [], uvArr = [];
        var waterlineY = D * 0.45 - draftFraction * D;

        for (var si = 0; si < LON_SEG; si++) {
          var t0 = si / LON_SEG, t1 = (si + 1) / LON_SEG;
          var x0 = (t0 - 0.5) * L, x1 = (t1 - 0.5) * L;

          for (var ri = 0; ri < RING_SEG; ri++) {
            var u0 = ri / RING_SEG, u1 = (ri + 1) / RING_SEG;
            var p00 = hullProfile(t0, u0);
            var p01 = hullProfile(t0, u1);
            var p10 = hullProfile(t1, u0);
            var p11 = hullProfile(t1, u1);

            for (var sIdx = 0; sIdx < 2; sIdx++) {
              var side = sIdx === 0 ? 1 : -1;
              var pts = [
                [x0, p00.y, side * p00.z, u0, t0],
                [x0, p01.y, side * p01.z, u1, t0],
                [x1, p10.y, side * p10.z, u0, t1],
                [x1, p10.y, side * p10.z, u0, t1],
                [x0, p01.y, side * p01.z, u1, t0],
                [x1, p11.y, side * p11.z, u1, t1],
              ];

              for (var k = 0; k < pts.length; k++) {
                var x = pts[k][0], y = pts[k][1], z = pts[k][2], u = pts[k][3], t = pts[k][4];
                verts.push(x, y, z);
                uvArr.push(t, u);
                normals.push(0, 1, 0);

                var aboveWater = y > waterlineY;
                var bootTop = !aboveWater && y > waterlineY - 0.25;
                var c;

                if (aboveWater) {
                  c = new THREE.Color(0xe0eaee);
                } else if (bootTop) {
                  c = new THREE.Color(0x607d8b);
                } else {
                  var relDepth = Math.min(1, (waterlineY - y) / (D * draftFraction + 0.1));
                  var lon = t;
                  var zoneId = 'flat_bottom';
                  if (lon < 0.09 && relDepth > 0.35) zoneId = 'bow_bulb';
                  else if (lon > 0.88 && relDepth > 0.25) zoneId = 'stern_bottom';
                  else if (relDepth > 0.68) zoneId = 'flat_bottom';
                  else if (relDepth > 0.35) zoneId = side > 0 ? 'stbd_bilge' : 'port_bilge';
                  else zoneId = 'boot_top';

                  if (Math.abs(lon - 0.42) < 0.04 && relDepth > 0.30 && relDepth < 0.55) zoneId = 'port_seachest';
                  if (Math.abs(lon - 0.52) < 0.04 && relDepth > 0.30 && relDepth < 0.55) zoneId = 'stbd_seachest';

                  var zone = findZone(zoneId);
                  c = CLASS_COLOR[zone ? zone.cls : 'Heavy'].clone();
                  c.multiplyScalar(0.65 + relDepth * 0.45);

                  var nx = Math.sin(x * 8.3 + relDepth * 12.1) * Math.cos(z * 6.7);
                  var noise = nx * 0.08;
                  c.r = Math.max(0, Math.min(1, c.r + noise));
                  c.g = Math.max(0, Math.min(1, c.g + noise * 0.4));
                  c.b = Math.max(0, Math.min(1, c.b + noise * 0.2));
                }

                colors.push(c.r, c.g, c.b);
              }
            }
          }
        }

        var hullGeo = new THREE.BufferGeometry();
        hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        hullGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        hullGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
        hullGeo.computeVertexNormals();

        var effectiveOpacity = xrayMode ? 0.35 : hullOpacity;
        var hullMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.6,
          metalness: 0.15,
          side: THREE.DoubleSide,
          transparent: effectiveOpacity < 1.0,
          opacity: effectiveOpacity,
        });

        hullMesh = new THREE.Mesh(hullGeo, hullMat);
        hullMesh.castShadow = true;
        hullMesh.userData.type = 'hull';
        vessel.add(hullMesh);
        pickableObjects.push(hullMesh);

        // Deck
        var deck = new THREE.Mesh(
          new THREE.BoxGeometry(L * 0.85, 0.2, B * 1.75),
          new THREE.MeshStandardMaterial({ color: 0x455a64, roughness: 0.9 })
        );
        deck.position.y = D * 0.45;
        vessel.add(deck);

        // Cargo Hatches
        var hatchMat = new THREE.MeshStandardMaterial({ color: 0x546e7a, roughness: 0.85 });
        var hatchGeo = new THREE.BoxGeometry(2.6, 0.14, B * 1.35);
        [-7.5, -4.2, -0.8, 2.6, 5.8].forEach(function (hx) {
          var h = new THREE.Mesh(hatchGeo, hatchMat);
          h.position.set(hx, D * 0.45 + 0.17, 0);
          vessel.add(h);
        });

        // Cranes
        var craneMat = new THREE.MeshStandardMaterial({ color: 0xc8a85a, roughness: 0.6 });
        [-5.5, -2, 1.2, 4.2].forEach(function (cx) {
          var base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.55, 10), craneMat);
          base.position.set(cx, D * 0.45 + 0.55, 0.2);
          vessel.add(base);
          var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 4.0, 10), craneMat);
          mast.position.set(cx, D * 0.45 + 2.7, 0.2);
          vessel.add(mast);
          var boom = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 2.6, 8), craneMat);
          boom.rotation.z = -0.65;
          boom.position.set(cx + 0.85, D * 0.45 + 4.0, 0.2);
          vessel.add(boom);
        });

        // Superstructure
        var superMat = new THREE.MeshStandardMaterial({ color: 0xeceff1, roughness: 0.55 });
        var sup = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.5, B * 1.6), superMat);
        sup.position.set(8.5, D * 0.45 + 2.6, 0);
        vessel.add(sup);
        var wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.45, B * 2.4), superMat);
        wing.position.set(8.5, D * 0.45 + 4.95, 0);
        vessel.add(wing);
        var funnel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.5, 0.65, 2.0, 12),
          new THREE.MeshStandardMaterial({ color: 0x1c2f3a, roughness: 0.7 })
        );
        funnel.position.set(8.6, D * 0.45 + 6.8, 0);
        vessel.add(funnel);

        buildPropeller();
        buildRudder();
        buildSeaChests();

        // Waterline plane
        var wlMesh = new THREE.Mesh(
          new THREE.BoxGeometry(L * 0.9, 0.04, B * 2.1),
          new THREE.MeshStandardMaterial({ color: 0x00c8ff, transparent: true, opacity: 0.35, roughness: 0.2 })
        );
        wlMesh.position.y = waterlineY;
        vessel.add(wlMesh);

        addWaterlineMarker(waterlineY);
      }

      // Ocean Water
      var waterGeo = new THREE.PlaneGeometry(120, 120, 44, 44);
      var waterMat = new THREE.MeshStandardMaterial({
        color: 0x0b3060,
        transparent: true,
        opacity: 0.7,
        roughness: 0.05,
        metalness: 0.1,
        side: THREE.DoubleSide,
      });
      var waterMesh = new THREE.Mesh(waterGeo, waterMat);
      waterMesh.rotation.x = -Math.PI / 2;
      waterMesh.position.y = 0.05;
      scene.add(waterMesh);

      var wPos = waterGeo.attributes.position;
      var wPhase = [];
      for (var i = 0; i < wPos.count; i++) {
        wPhase.push(Math.random() * Math.PI * 2);
      }

      // Depth reference grid
      var grid = new THREE.GridHelper(80, 40, 0x0d2a44, 0x071520);
      grid.position.y = -D * 0.55 - 3;
      scene.add(grid);

      // 3D Pulsing Target Beacon for Selected Zone
      var zoneMarker = new THREE.Group();
      var markerCoreMat = new THREE.MeshBasicMaterial({
        color: 0xff2222,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      });
      var markerCore = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), markerCoreMat);
      markerCore.renderOrder = 21;
      zoneMarker.add(markerCore);

      var markerRingMat = new THREE.MeshBasicMaterial({
        color: 0xff2222,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      });
      var markerRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.52, 32), markerRingMat);
      markerRing.renderOrder = 20;
      zoneMarker.add(markerRing);

      var markerHaloMat = new THREE.MeshBasicMaterial({
        color: 0xff2222,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45,
        depthTest: false,
      });
      var markerHalo = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.66, 32), markerHaloMat);
      markerHalo.renderOrder = 19;
      zoneMarker.add(markerHalo);

      zoneMarker.visible = false;
      scene.add(zoneMarker);

      // Small, non-pulsing hover indicator (separate meshes from the pinned beacon)
      var hoverMarker = new THREE.Group();
      var hoverDotMat = new THREE.MeshBasicMaterial({ color: 0x00c8ff, transparent: true, opacity: 0.9, depthTest: false });
      var hoverDot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), hoverDotMat);
      hoverDot.renderOrder = 18;
      hoverMarker.add(hoverDot);
      var hoverRingMat = new THREE.MeshBasicMaterial({ color: 0x00c8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.75, depthTest: false });
      var hoverRing = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 28), hoverRingMat);
      hoverRing.renderOrder = 17;
      hoverMarker.add(hoverRing);
      hoverMarker.visible = false;
      scene.add(hoverMarker);
      var hoverLocal = new THREE.Vector3();

      // Pinned selection: the single source of truth. Point and normal are
      // vessel-local, so the beacon follows bobbing and draft rebuilds.
      var pinnedZone = null;
      var pinnedPoint = null;
      var pinnedNormal = null; // null = chip/anchor pin, always treated as visible
      var pinnedFromAnchor = false;
      var BEACON_HIDDEN_OPACITY = 0.25;
      var beaconVis = 1; // 1 = facing the camera, fades to BEACON_HIDDEN_OPACITY when behind the hull
      var beaconNormal = new THREE.Vector3();
      var beaconToCam = new THREE.Vector3();

      function zoneColor(zone) {
        return CLASS_COLOR[zone.cls] || new THREE.Color(0x00c8ff);
      }

      function getAnchorPoint(zone) {
        var ay = zone.anchor[1];
        if (zone.id === 'boot_top') {
          ay = (D * 0.45 - draftFraction * D) - 0.12;
        }
        return new THREE.Vector3(zone.anchor[0], ay, zone.anchor[2]);
      }

      function pinZone(zone, localPoint, localNormal) {
        pinnedZone = zone;
        pinnedFromAnchor = !localPoint;
        if (localPoint) pinnedPoint = localPoint.clone();
        else pinnedPoint = zone.anchor ? getAnchorPoint(zone) : new THREE.Vector3();
        pinnedNormal = localNormal ? localNormal.clone().normalize() : null;

        var col = zoneColor(zone);
        markerCoreMat.color.copy(col);
        markerRingMat.color.copy(col);
        markerHaloMat.color.copy(col);
        beaconVis = 1;
        zoneMarker.visible = true;

        previewZoneId = null;
        renderZoneDetails(zone, { preview: false });
        syncZoneChips(zone.id);
        syncPinHeader(true);
        announce(zoneSummaryHtml(zone));
      }

      function releasePin() {
        if (!pinnedZone) return;
        pinnedZone = null;
        pinnedPoint = null;
        pinnedNormal = null;
        pinnedFromAnchor = false;
        zoneMarker.visible = false;
        syncZoneChips(null);
        syncPinHeader(false);
        renderEmptyInspector();
        announce('<span>Zone released</span>');
      }

      // Pinning the zone that is already pinned releases it. Returns true when a pin was set.
      function togglePin(zone, localPoint, localNormal) {
        if (pinnedZone && pinnedZone.id === zone.id) {
          releasePin();
          return false;
        }
        pinZone(zone, localPoint, localNormal);
        return true;
      }

      function showHover(hit) {
        hoverLocal.copy(hit.localPoint);
        var col = zoneColor(hit.zone);
        hoverDotMat.color.copy(col);
        hoverRingMat.color.copy(col);
        hoverMarker.visible = true;
        if (!pinnedZone && previewZoneId !== hit.zone.id) {
          previewZoneId = hit.zone.id;
          renderZoneDetails(hit.zone, { preview: true });
        }
      }

      function hideHover() {
        hoverMarker.visible = false;
        if (tooltip) tooltip.style.display = 'none';
        if (!pinnedZone && previewZoneId !== null) renderEmptyInspector();
      }

      // Camera Orbit + Smooth Lerp
      var DEFAULT_VIEW = VIEW_PRESETS.overview;
      var theta = DEFAULT_VIEW.theta;
      var phi = DEFAULT_VIEW.phi;
      var radius = DEFAULT_VIEW.radius;
      var targetTheta = theta;
      var targetPhi = phi;
      var targetRadius = radius;
      var isLerping = false;
      var lookTarget = new THREE.Vector3(0, -0.8, 0);

      function updateWaterVisibility() {
        var camY = camera.position.y;
        var waterY = waterMesh.position.y;
        if (camY <= waterY - 0.8) {
          waterMat.opacity = 0.1;
          waterMat.depthWrite = false;
        } else if (camY >= waterY + 1.8) {
          waterMat.opacity = 0.7;
          waterMat.depthWrite = true;
        } else {
          var fadeT = (camY - (waterY - 0.8)) / 2.6;
          waterMat.opacity = 0.1 + fadeT * 0.6;
          waterMat.depthWrite = fadeT > 0.5;
        }
      }

      function applyCamera() {
        camera.position.set(
          lookTarget.x + radius * Math.sin(phi) * Math.sin(theta),
          lookTarget.y + radius * Math.cos(phi),
          lookTarget.z + radius * Math.sin(phi) * Math.cos(theta)
        );
        camera.lookAt(lookTarget);
        updateWaterVisibility();
      }

      function animateToView(t, p, r) {
        targetTheta = t;
        targetPhi = Math.max(PHI_MIN, Math.min(PHI_MAX, p));
        targetRadius = Math.max(10, Math.min(62, r));
        isLerping = true;
      }

      function setActivePresetUI(presetName) {
        presetBtns.forEach(function (btn) {
          var active = presetName && btn.getAttribute('data-view-preset') === presetName;
          btn.classList.toggle('is-active', Boolean(active));
          btn.setAttribute('aria-pressed', String(Boolean(active)));
        });
      }

      // Container-aware Resize
      function resizeRenderer() {
        var rect = stage.getBoundingClientRect();
        var w = Math.max(1, Math.round(rect.width));
        var h = Math.max(1, Math.round(rect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        // Adapt default zoom slightly for portrait mobile viewports so full vessel fits comfortably
        if (w < 540 && !isLerping && radius < 38) {
          radius = Math.max(radius, 39);
          targetRadius = radius;
          applyCamera();
        }
      }

      buildVessel();
      applyCamera();
      resizeRenderer();

      if ('ResizeObserver' in window) {
        var ro = new ResizeObserver(function () {
          resizeRenderer();
        });
        ro.observe(stage);
      } else {
        window.addEventListener('resize', resizeRenderer);
      }

      // Raycasting (uses canvas bounding rect, NOT window size!)
      var raycaster = new THREE.Raycaster();
      var pointerNDC = new THREE.Vector2();

      function pickZoneAtClientPos(clientX, clientY) {
        var rect = canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNDC, camera);

        var hits = raycaster.intersectObjects(pickableObjects, false);
        if (hits.length === 0) return null;

        var obj = hits[0].object;
        var pt = hits[0].point;
        var zone = obj.userData.zone || null;

        if (!zone && obj === hullMesh) {
          var lon = (pt.x / L) + 0.5;
          var wlY = D * 0.45 - draftFraction * D;
          var relDepth = Math.min(1, Math.max(0, (wlY - pt.y) / (D * draftFraction + 0.01)));

          if (pt.y > wlY) {
            zone = lon < 0.25 ? findZone('bow_top') : findZone('mid_top');
          } else if (lon < 0.09 && relDepth > 0.35) {
            zone = findZone('bow_bulb');
          } else if (lon > 0.88 && relDepth > 0.25) {
            zone = findZone('stern_bottom');
          } else if (relDepth > 0.68) {
            zone = findZone('flat_bottom');
          } else if (relDepth > 0.35) {
            // Fixed precedence bug from original file
            zone = findZone(pt.z > 0 ? 'stbd_bilge' : 'port_bilge');
          } else {
            zone = findZone('boot_top');
          }

          if (Math.abs(lon - 0.42) < 0.04 && relDepth > 0.3 && relDepth < 0.55) zone = findZone('port_seachest');
          if (Math.abs(lon - 0.52) < 0.04 && relDepth > 0.3 && relDepth < 0.55) zone = findZone('stbd_seachest');
        }

        // Vessel-local point and a normal that faces the viewer (the hull is double-sided)
        vessel.updateMatrixWorld();
        var localPoint = vessel.worldToLocal(pt.clone());
        var localNormal = null;
        if (hits[0].face) {
          var n = hits[0].face.normal.clone().transformDirection(obj.matrixWorld);
          if (n.dot(raycaster.ray.direction) > 0) n.negate();
          localNormal = n.transformDirection(new THREE.Matrix4().copy(vessel.matrixWorld).invert());
        }

        return { zone: zone, point: pt, localPoint: localPoint, localNormal: localNormal };
      }

      // Pointer / Mouse interaction (supports dragging smoothly outside canvas bounds)
      var isDragging = false;
      var prevX = 0, prevY = 0;
      var downX = 0, downY = 0;

      // Browsers follow a tap with emulated mouse events; ignore those so a tap
      // doesn't pin and then immediately toggle the pin off again.
      var lastTouchTime = 0;
      function isEmulatedMouse() {
        return Date.now() - lastTouchTime < 800;
      }
      canvas.addEventListener('touchstart', function () { lastTouchTime = Date.now(); }, { passive: true });
      canvas.addEventListener('touchend', function () { lastTouchTime = Date.now(); }, { passive: true });

      function stopDragging() {
        if (!isDragging) return;
        isDragging = false;
        canvas.style.cursor = 'grab';
        document.body.style.userSelect = '';
      }

      canvas.addEventListener('mousedown', function (e) {
        if (e.button !== 0 || isEmulatedMouse()) return;
        isDragging = true;
        isLerping = false;
        prevX = downX = e.clientX;
        prevY = downY = e.clientY;
        canvas.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      });

      window.addEventListener('mouseup', function (e) {
        if (!isDragging) return;
        stopDragging();
        var dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (dist < 6) {
          var hit = pickZoneAtClientPos(e.clientX, e.clientY);
          if (hit && hit.zone) togglePin(hit.zone, hit.localPoint, hit.localNormal);
          else releasePin();
        }
      });

      window.addEventListener('blur', stopDragging);

      window.addEventListener('mousemove', function (e) {
        if (!isDragging) return;
        theta -= (e.clientX - prevX) * 0.007;
        phi = Math.max(PHI_MIN, Math.min(PHI_MAX, phi - (e.clientY - prevY) * 0.007));
        prevX = e.clientX;
        prevY = e.clientY;
        setActivePresetUI(null);
        applyCamera();
        hideHover();
      });

      canvas.addEventListener('mousemove', function (e) {
        if (isDragging || isEmulatedMouse()) return;

        var hit = pickZoneAtClientPos(e.clientX, e.clientY);
        var zone = hit ? hit.zone : null;
        if (zone) {
          var rect = stage.getBoundingClientRect();
          if (tooltip) {
            var tx = Math.min(rect.width - 170, Math.max(12, e.clientX - rect.left + 14));
            var ty = Math.min(rect.height - 44, Math.max(12, e.clientY - rect.top - 16));
            var hex = CLASS_HEX[zone.cls] || '#00e5a0';
            tooltip.innerHTML =
              '<span class="hv-tooltip__dot" style="background:' + hex + ';"></span>' +
              '<span>' + zone.name + '</span>' +
              '<span class="hv-tooltip__cls" style="color:' + hex + ';">' + zone.cls + '</span>';
            tooltip.style.left = tx + 'px';
            tooltip.style.top = ty + 'px';
            tooltip.style.display = 'flex';
          }
          showHover(hit);
          canvas.style.cursor = 'crosshair';
        } else {
          hideHover();
          canvas.style.cursor = 'grab';
        }
      });

      canvas.addEventListener('mouseleave', hideHover);

      // Scroll-safe wheel zoom: zooms in Fullscreen or with Ctrl/Cmd, otherwise lets page scroll smoothly
      var wheelHintTimer = null;
      canvas.addEventListener('wheel', function (e) {
        if (isFullscreenActive() || e.ctrlKey || e.metaKey) {
          e.preventDefault();
          isLerping = false;
          radius = Math.max(10, Math.min(65, radius + e.deltaY * 0.035));
          applyCamera();
        } else if (wheelHint) {
          wheelHint.classList.add('is-visible');
          clearTimeout(wheelHintTimer);
          wheelHintTimer = setTimeout(function () {
            wheelHint.classList.remove('is-visible');
          }, 1800);
        }
      }, { passive: false });

      // Touch controls: 1-finger orbit, 2-finger pinch zoom, tap-to-inspect
      var touchStartPos = null;
      var touchMoved = false;
      var prevTouch = null;
      var prevPinchDist = null;

      canvas.addEventListener('touchstart', function (e) {
        if (!touchInteractive && !isFullscreenActive()) return;
        isLerping = false;
        if (e.touches.length === 1) {
          prevTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          touchStartPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          touchMoved = false;
          prevPinchDist = null;
        } else if (e.touches.length === 2) {
          touchMoved = true;
          prevTouch = null;
          prevPinchDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
        }
      }, { passive: true });

      canvas.addEventListener('touchmove', function (e) {
        if (!touchInteractive && !isFullscreenActive()) return;
        if (e.touches.length === 1 && prevTouch) {
          var dx = e.touches[0].clientX - prevTouch.x;
          var dy = e.touches[0].clientY - prevTouch.y;
          if (touchStartPos && Math.hypot(e.touches[0].clientX - touchStartPos.x, e.touches[0].clientY - touchStartPos.y) > 8) {
            touchMoved = true;
          }
          theta -= dx * 0.008;
          phi = Math.max(PHI_MIN, Math.min(PHI_MAX, phi - dy * 0.008));
          prevTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          setActivePresetUI(null);
          applyCamera();
          e.preventDefault();
        } else if (e.touches.length === 2 && prevPinchDist !== null) {
          var dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          var delta = prevPinchDist - dist;
          radius = Math.max(10, Math.min(65, radius + delta * 0.07));
          prevPinchDist = dist;
          applyCamera();
          e.preventDefault();
        }
      }, { passive: false });

      canvas.addEventListener('touchend', function (e) {
        if (!touchInteractive && !isFullscreenActive()) return;
        if (!touchMoved && touchStartPos && e.changedTouches.length === 1) {
          var t = e.changedTouches[0];
          var hit = pickZoneAtClientPos(t.clientX, t.clientY);
          if (hit && hit.zone) togglePin(hit.zone, hit.localPoint, hit.localNormal);
          else releasePin();
        }
        if (e.touches.length < 2) prevPinchDist = null;
        if (e.touches.length === 0) {
          prevTouch = null;
          touchStartPos = null;
        }
      }, { passive: true });

      // Keyboard navigation when canvas is focused
      canvas.addEventListener('keydown', function (e) {
        var handled = true;
        if (e.key === 'ArrowLeft') { isLerping = false; theta -= 0.12; setActivePresetUI(null); }
        else if (e.key === 'ArrowRight') { isLerping = false; theta += 0.12; setActivePresetUI(null); }
        else if (e.key === 'ArrowUp') { isLerping = false; phi = Math.max(PHI_MIN, phi - 0.08); setActivePresetUI(null); }
        else if (e.key === 'ArrowDown') { isLerping = false; phi = Math.min(PHI_MAX, phi + 0.08); setActivePresetUI(null); }
        else if (e.key === '+' || e.key === '=') { isLerping = false; radius = Math.max(10, radius - 2.5); }
        else if (e.key === '-' || e.key === '_') { isLerping = false; radius = Math.min(65, radius + 2.5); }
        else { handled = false; }

        if (handled) {
          e.preventDefault();
          applyCamera();
        }
      });

      // UI Controls wiring
      function syncXrayUI() {
        btnXray.forEach(function (btn) {
          btn.classList.toggle('is-active', xrayMode);
          btn.setAttribute('aria-pressed', String(xrayMode));
        });
      }

      function applyPreset(presetName) {
        var preset = VIEW_PRESETS[presetName];
        if (!preset) return;
        setActivePresetUI(presetName);
        var r = stage.clientWidth < 540 ? preset.radius + 7 : preset.radius;
        animateToView(preset.theta, preset.phi, r);
      }

      // Wires a manual-entry number box to a setter. Valid in-range values apply
      // live while typing; Enter/blur clamps and normalizes; Escape reverts.
      function bindNumberInput(numEl, min, max, getValue, setValue) {
        if (!numEl) return;
        numEl.addEventListener('input', function () {
          var v = parseFloat(numEl.value);
          if (isFinite(v) && v >= min && v <= max) setValue(v, { fromNumber: true });
        });
        numEl.addEventListener('change', function () {
          var v = parseFloat(numEl.value);
          setValue(isFinite(v) ? v : getValue());
        });
        numEl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            numEl.blur();
          } else if (e.key === 'Escape') {
            // Don't let Escape also exit the CSS fullscreen fallback
            e.stopPropagation();
            numEl.value = String(getValue());
            numEl.blur();
          }
        });
      }

      function getDraft() {
        return Math.round(draftFraction * 100);
      }

      // value: 20 .. 80, in percent
      function setDraft(value, opts) {
        var v = Math.max(20, Math.min(80, Math.round(value) || 0));
        draftFraction = v / 100;
        if (draftInput) draftInput.value = String(v);
        if (draftNum && !(opts && opts.fromNumber)) draftNum.value = String(v);
        buildVessel();
        if (pinnedZone && pinnedFromAnchor && pinnedZone.anchor) {
          pinnedPoint.copy(getAnchorPoint(pinnedZone));
        }
      }

      if (draftInput) {
        draftInput.addEventListener('input', function () {
          setDraft(parseInt(this.value, 10));
        });
      }
      bindNumberInput(draftNum, 20, 80, getDraft, setDraft);

      // Single source of truth for hull see-through-ness.
      // value: 0 (solid hull) .. 80 (most see-through), in percent.
      // Any change not coming from the X-Ray button turns X-Ray off.
      // opts.fromNumber: the number box is the source, so don't rewrite it mid-typing.
      function setHullTransparency(value, opts) {
        var fromXray = Boolean(opts && opts.fromXray);
        var v = Math.max(0, Math.min(80, Math.round(value) || 0));
        if (!fromXray) {
          xrayMode = false;
          transparencyBeforeXray = null;
        }
        hullOpacity = (100 - v) / 100;
        if (transparencyInput) transparencyInput.value = String(v);
        if (transparencyNum && !(opts && opts.fromNumber)) transparencyNum.value = String(v);
        if (hullMesh) {
          hullMesh.material.transparent = hullOpacity < 1.0;
          hullMesh.material.opacity = hullOpacity;
        }
        syncXrayUI();
      }

      if (transparencyInput) {
        transparencyInput.addEventListener('input', function () {
          setHullTransparency(parseInt(this.value, 10));
        });
      }
      bindNumberInput(transparencyNum, 0, 80, function () {
        return Math.round((1 - hullOpacity) * 100);
      }, setHullTransparency);

      btnXray.forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (!xrayMode) {
            transparencyBeforeXray = Math.round((1 - hullOpacity) * 100);
            xrayMode = true;
            setHullTransparency(XRAY_TRANSPARENCY, { fromXray: true });
          } else {
            var restore = transparencyBeforeXray === null ? 0 : transparencyBeforeXray;
            xrayMode = false;
            transparencyBeforeXray = null;
            setHullTransparency(restore, { fromXray: true });
          }
        });
      });

      presetBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var presetName = btn.getAttribute('data-view-preset');
          applyPreset(presetName);
        });
      });

      if (btnZoomIn) {
        btnZoomIn.addEventListener('click', function () {
          animateToView(theta, phi, Math.max(10, (isLerping ? targetRadius : radius) - 4));
        });
      }

      if (btnZoomOut) {
        btnZoomOut.addEventListener('click', function () {
          animateToView(theta, phi, Math.min(62, (isLerping ? targetRadius : radius) + 4));
        });
      }

      // Quick-select zone chips smoothly orbit camera & place 3D target beacon!
      zoneChips.forEach(function (chip) {
        chip.addEventListener('click', function () {
          var id = chip.getAttribute('data-zone-select');
          var zone = findZone(id);
          if (!zone) return;
          // Releasing (chip of the pinned zone) leaves the camera where it is
          if (!togglePin(zone, null, null)) return;
          setActivePresetUI(null);
          if (zone.focus) {
            var r = stage.clientWidth < 540 ? zone.focus.radius + 7 : zone.focus.radius;
            animateToView(zone.focus.theta, zone.focus.phi, r);
          }
        });
      });

      // Release: Escape anywhere inside the viewer, or the inspector's release button
      root.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && pinnedZone) {
          // Keep this Escape from also leaving the CSS fullscreen fallback
          e.stopPropagation();
          releasePin();
        }
      });

      if (btnReleasePin) {
        btnReleasePin.addEventListener('click', function () {
          releasePin();
          // The button is hidden now; keep keyboard focus inside the viewer
          canvas.focus({ preventScroll: true });
        });
      }

      // Pause rendering when off-screen or tab hidden
      var isVisible = true;
      var rafId = null;

      if ('IntersectionObserver' in window) {
        var visObserver = new IntersectionObserver(function (entries) {
          isVisible = entries[0].isIntersecting;
          if (isVisible && !rafId) loop();
        }, { threshold: 0.01 });
        visObserver.observe(stage);
      }

      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && isVisible && !rafId) {
          loop();
        }
      });

      // Hide loader smoothly
      if (loader) {
        loader.classList.add('is-hidden');
        setTimeout(function () {
          loader.style.display = 'none';
        }, 350);
      }

      var time = 0;

      function loop() {
        if (!isVisible || document.hidden) {
          rafId = null;
          return;
        }
        rafId = requestAnimationFrame(loop);
        time += 0.016;

        // Smooth camera transition
        if (isLerping) {
          var dTheta = targetTheta - theta;
          // Shortest angular path
          while (dTheta > Math.PI) dTheta -= Math.PI * 2;
          while (dTheta < -Math.PI) dTheta += Math.PI * 2;
          theta += dTheta * 0.09;
          phi += (targetPhi - phi) * 0.09;
          radius += (targetRadius - radius) * 0.09;
          applyCamera();
          if (Math.abs(dTheta) < 0.004 && Math.abs(targetPhi - phi) < 0.004 && Math.abs(targetRadius - radius) < 0.06) {
            theta = targetTheta;
            phi = targetPhi;
            radius = targetRadius;
            isLerping = false;
            applyCamera();
          }
        }

        if (!prefersReducedMotion) {
          if (vessel.userData.propG) {
            vessel.userData.propG.rotation.x += 0.07;
          }
          for (var i = 0; i < wPos.count; i++) {
            wPos.setZ(
              i,
              Math.sin(time * 0.7 + wPos.getX(i) * 0.25 + wPhase[i]) * 0.14 +
              Math.cos(time * 0.45 + wPos.getY(i) * 0.3 + wPhase[i]) * 0.07
            );
          }
          wPos.needsUpdate = true;
          vessel.position.y = Math.sin(time * 0.38) * 0.05;
        }

        // Pinned beacon: follow the vessel; fade and stop pulsing when the pinned point faces away
        if (zoneMarker.visible && pinnedPoint) {
          vessel.updateMatrixWorld();
          zoneMarker.position.copy(pinnedPoint);
          vessel.localToWorld(zoneMarker.position);
          var facing = true;
          if (pinnedNormal) {
            beaconNormal.copy(pinnedNormal).transformDirection(vessel.matrixWorld);
            beaconToCam.copy(camera.position).sub(zoneMarker.position);
            facing = beaconNormal.dot(beaconToCam) > 0;
          }
          beaconVis += ((facing ? 1 : BEACON_HIDDEN_OPACITY) - beaconVis) * 0.15;
          // 1 when fully visible, 0 when fully faded
          var pulseWeight = (beaconVis - BEACON_HIDDEN_OPACITY) / (1 - BEACON_HIDDEN_OPACITY);

          markerRing.lookAt(camera.position);
          markerHalo.lookAt(camera.position);
          markerCoreMat.opacity = 0.95 * beaconVis;
          markerRingMat.opacity = 0.85 * beaconVis;
          if (!prefersReducedMotion) {
            var pulse = 1 + Math.sin(time * 3.8) * 0.14 * pulseWeight;
            markerRing.scale.set(pulse, pulse, 1);
            var haloCycle = (time * 0.75) % 1;
            var haloScale = 0.85 + haloCycle * 0.85;
            markerHalo.scale.set(haloScale, haloScale, 1);
            markerHaloMat.opacity = (1 - haloCycle) * 0.55 * pulseWeight;
          } else {
            markerHaloMat.opacity = 0.45 * pulseWeight;
          }
        }

        // Hover indicator follows the vessel bobbing
        if (hoverMarker.visible) {
          vessel.updateMatrixWorld();
          hoverMarker.position.copy(hoverLocal);
          vessel.localToWorld(hoverMarker.position);
          hoverRing.lookAt(camera.position);
        }

        renderer.render(scene, camera);
      }

      loop();
    });
  }

  // Lazy-boot the 3D viewer as the user approaches the Case Study section
  function bootstrap() {
    var viewers = document.querySelectorAll('[data-hull-viewer]');
    if (!viewers.length) return;

    if ('IntersectionObserver' in window) {
      var bootObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              initHullViewer(entry.target);
              bootObserver.unobserve(entry.target);
            }
          });
        },
        { rootMargin: '350px 0px' }
      );
      viewers.forEach(function (v) { bootObserver.observe(v); });
    } else {
      viewers.forEach(initHullViewer);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
