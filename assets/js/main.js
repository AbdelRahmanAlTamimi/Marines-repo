/* ==========================================================================
   Marines — main.js
   Minimal deferred JavaScript for:
   1. Mobile navigation toggle
   2. Scroll-triggered animations (IntersectionObserver)
   3. Active navigation highlighting
   4. Animated stat counters
   5. Case-study anchor: land with the 3D viewer fully in view
   ========================================================================== */

(function () {
  'use strict';

  /* -----------------------------------------------------------------------
     1. MOBILE NAVIGATION TOGGLE
     ----------------------------------------------------------------------- */
  const hamburger = document.getElementById('nav-toggle');
  const mobileMenu = document.getElementById('nav-mobile');

  if (hamburger && mobileMenu) {
    hamburger.addEventListener('click', function () {
      const isOpen = hamburger.getAttribute('aria-expanded') === 'true';
      hamburger.setAttribute('aria-expanded', String(!isOpen));
      mobileMenu.classList.toggle('is-open');
    });

    // Close mobile menu on link click
    mobileMenu.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        hamburger.setAttribute('aria-expanded', 'false');
        mobileMenu.classList.remove('is-open');
      });
    });
  }

  /* -----------------------------------------------------------------------
     2. SCROLL-TRIGGERED ANIMATIONS
     ----------------------------------------------------------------------- */
  var animatedElements = document.querySelectorAll('.animate-on-scroll');

  if (animatedElements.length > 0 && 'IntersectionObserver' in window) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );

    animatedElements.forEach(function (el) {
      observer.observe(el);
    });
  } else {
    // Fallback: show all immediately
    animatedElements.forEach(function (el) {
      el.classList.add('is-visible');
    });
  }

  /* -----------------------------------------------------------------------
     3. ACTIVE NAVIGATION HIGHLIGHTING
     ----------------------------------------------------------------------- */
  var sections = document.querySelectorAll('section[id]');
  var navLinks = document.querySelectorAll('.nav__links a[href^="#"]');

  function updateActiveNav() {
    var scrollPos = window.scrollY + 120;

    sections.forEach(function (section) {
      var top = section.offsetTop;
      var height = section.offsetHeight;
      var id = section.getAttribute('id');

      if (scrollPos >= top && scrollPos < top + height) {
        navLinks.forEach(function (link) {
          link.classList.remove('active');
          if (link.getAttribute('href') === '#' + id) {
            link.classList.add('active');
          }
        });
      }
    });
  }

  window.addEventListener('scroll', updateActiveNav, { passive: true });
  updateActiveNav();

  /* -----------------------------------------------------------------------
     4. ANIMATED STAT COUNTERS
     ----------------------------------------------------------------------- */
  var statValues = document.querySelectorAll('.stat__value');

  if (statValues.length > 0 && 'IntersectionObserver' in window) {
    var statsObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            animateCounter(entry.target);
            statsObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.5 }
    );

    statValues.forEach(function (el) {
      statsObserver.observe(el);
    });
  }

  function animateCounter(el) {
    var text = el.textContent.trim();
    // Extract leading number and keep the rest as suffix (e.g., "24/7" → 24, "/7")
    var match = text.match(/^(\d+)(.*)/);
    if (!match) return;

    var target = parseInt(match[1], 10);
    var suffix = match[2];

    if (isNaN(target)) return;

    var duration = 1200;
    var startTime = null;

    function step(currentTime) {
      if (!startTime) startTime = currentTime;
      var progress = Math.min((currentTime - startTime) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
      var current = Math.round(eased * target);

      el.textContent = current + suffix;

      if (progress < 1) {
        requestAnimationFrame(step);
      }
    }

    requestAnimationFrame(step);
  }

  /* -----------------------------------------------------------------------
     5. NAV SCROLL SHADOW
     ----------------------------------------------------------------------- */
  var nav = document.querySelector('.nav');

  if (nav) {
    function updateNavShadow() {
      if (window.scrollY > 10) {
        nav.classList.add('scrolled');
      } else {
        nav.classList.remove('scrolled');
      }
    }

    window.addEventListener('scroll', updateNavShadow, { passive: true });
    updateNavShadow();
  }

  /* -----------------------------------------------------------------------
     5. CASE-STUDY ANCHOR
     The #case-study section starts with a heading and intro, so a plain
     fragment jump leaves the 3D viewer partly below the fold. Scroll so the
     viewer sits just under the sticky nav instead (the intro scrolls above).
     ----------------------------------------------------------------------- */
  var caseStudyViewer = document.querySelector('#case-study .hull-viewer');

  function scrollToCaseStudyViewer(instant) {
    if (!caseStudyViewer) return false;
    var navInner = document.querySelector('.nav__inner');
    var navH = navInner ? navInner.offsetHeight : 0;
    // offsetTop chain ignores transforms, so the reveal animation can't skew it
    var top = 0;
    var el = caseStudyViewer;
    while (el) {
      top += el.offsetTop;
      el = el.offsetParent;
    }
    // Centre the viewer in the space left below the nav when there is slack
    var slack = Math.max(0, window.innerHeight - navH - caseStudyViewer.offsetHeight);
    var y = Math.max(0, top - navH - slack / 2);
    if (instant) {
      // Bypass the global smooth scroll-behavior so the browser's own
      // fragment scroll can't interrupt an in-flight animation
      var root = document.documentElement;
      var prev = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      window.scrollTo(0, y);
      root.style.scrollBehavior = prev;
    } else {
      window.scrollTo(0, y);
    }
    return true;
  }

  document.querySelectorAll('a[href="#case-study"]').forEach(function (link) {
    link.addEventListener('click', function (e) {
      if (scrollToCaseStudyViewer()) {
        e.preventDefault();
        if (window.history && history.pushState) history.pushState(null, '', '#case-study');
      }
    });
  });

  if (window.location.hash === '#case-study') {
    // Wait for images/fonts above the section so the measured offset is final
    window.addEventListener('load', function () {
      setTimeout(function () {
        scrollToCaseStudyViewer(true);
      }, 0);
    });
  }
})();
