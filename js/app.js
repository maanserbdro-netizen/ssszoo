/* =========================================================
   قلم — منطق التطبيق
   ========================================================= */
(() => {
  'use strict';

  /* ================= الثوابت ================= */
  const LS_PROJECTS = 'qalam.projects.v1';
  const LS_APP = 'qalam.app.v1';
  const DEFAULT_BASE = 'https://api.openai.com/v1';
  const DEFAULT_COMMANDS = { h1: 'عنوان رئيسي', h2: 'عنوان ثانوي', p: 'نص عادي' };
  const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

  const FONT_STACKS = {
    'Traditional Arabic': "'Amiri', 'Traditional Arabic', 'Times New Roman', serif",
    'Simplified Arabic': "'Amiri', 'Simplified Arabic', 'Times New Roman', serif",
    'Sakkal Majalla': "'Amiri', 'Sakkal Majalla', 'Times New Roman', serif",
    'Amiri': "'Amiri', 'Times New Roman', serif",
    'Arial': "'IBM Plex Sans Arabic', Arial, sans-serif",
    'Tahoma': "'IBM Plex Sans Arabic', Tahoma, sans-serif",
    'Times New Roman': "'Times New Roman', 'Amiri', serif"
  };

  const ICONS = {
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"></path><path d="M14 2v6h6"></path><path d="M8 13h8M8 17h5"></path></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M6 7l1 13h10l1-13"></path><path d="M10 11v5M14 11v5"></path></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"></path></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"></path></svg>'
  };

  const SAMPLE = {
    title: 'أثر الذكاء الاصطناعي في التعليم',
    h1: 'المقدمة',
    h2: 'أهمية الدراسة',
    body: 'يشهد العصر الحالي تطوراً متسارعاً في تقنيات الذكاء الاصطناعي، وأصبح توظيفها في التعليم ضرورة ملحّة. وتُعدّ هذه التقنيات — مثل ChatGPT وDeepSeek — أدوات مساعدة في البحث والتحرير.'
  };

  /* ================= الحالة ================= */
  let projects = [];
  let appPrefs = {
    apiKey: '',
    model: 'whisper-1',
    baseUrl: DEFAULT_BASE,
    lang: 'ar-SA'
  };
  let current = null;
  let currentTargetId = null;
  let wizard = null;
  let saveTimer = null;
  let headingTimer = null;
  let installPrompt = null;
  let confirmCallback = null;

  let pendingTranscription = null;
  let trAbort = null;
  let trElapsedTimer = null;
  let trElapsed = 0;

  const rec = {
    active: false,
    mode: null,
    recog: null,
    stopRequested: false,
    startedAt: 0,
    timer: null,
    hint: '',
    media: null
  };

  /* ================= أدوات مساعدة ================= */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function uid() {
    return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escAttr(value) {
    return esc(value).replace(/\n/g, ' ');
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function safeParse(raw, fallback) {
    try {
      const value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (err) {
      return fallback;
    }
  }

  function debounce(fn, ms) {
    let timer = null;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function ptToPx(pt) {
    return Math.round(Number(pt) * 1.333);
  }

  function fmtSize(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' ك.ب';
    return (bytes / (1024 * 1024)).toFixed(1) + ' م.ب';
  }

  function fmtDate(ts) {
    try {
      return new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short' }).format(new Date(ts || Date.now()));
    } catch (err) {
      return '';
    }
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function fontStack(name) {
    return FONT_STACKS[name] || FONT_STACKS['Traditional Arabic'];
  }

  function normalizeHex(value, fallback) {
    const v = String(value || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toUpperCase();
    if (/^[0-9a-f]{6}$/i.test(v)) return '#' + v.toUpperCase();
    return fallback;
  }

  function clampInt(value, min, max, fallback) {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return clamp(n, min, max);
  }

  function countWords(project) {
    if (!project) return 0;
    const text = [project.title || '', ...(project.blocks || []).map(b => b.text || '')].join(' ');
    return text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  }

  function sanitizeFileBase(name) {
    const base = String(name || '')
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '');
    return base.slice(0, 90) || 'بحث';
  }

  /* ================= الإعدادات الافتراضية ================= */
  function defaultSettings() {
    return {
      titleSize: 24,
      h1Size: 18,
      h2Size: 15,
      bodySize: 13,
      titleColor: '#0B4F47',
      h1Color: '#0B6B5F',
      h2Color: '#A97D24',
      bodyColor: '#24312E',
      fontFamily: 'Traditional Arabic',
      commands: { ...DEFAULT_COMMANDS }
    };
  }

  function mergeSettings(raw) {
    const d = defaultSettings();
    const s = raw && typeof raw === 'object' ? raw : {};
    const commands = (s.commands && typeof s.commands === 'object') ? s.commands : {};
    return {
      titleSize: clampInt(s.titleSize, 10, 48, d.titleSize),
      h1Size: clampInt(s.h1Size, 10, 40, d.h1Size),
      h2Size: clampInt(s.h2Size, 9, 36, d.h2Size),
      bodySize: clampInt(s.bodySize, 8, 30, d.bodySize),
      titleColor: normalizeHex(s.titleColor, d.titleColor),
      h1Color: normalizeHex(s.h1Color, d.h1Color),
      h2Color: normalizeHex(s.h2Color, d.h2Color),
      bodyColor: normalizeHex(s.bodyColor, d.bodyColor),
      fontFamily: FONT_STACKS[s.fontFamily] ? s.fontFamily : d.fontFamily,
      commands: {
        h1: typeof commands.h1 === 'string' ? commands.h1 : d.commands.h1,
        h2: typeof commands.h2 === 'string' ? commands.h2 : d.commands.h2,
        p: typeof commands.p === 'string' ? commands.p : d.commands.p
      }
    };
  }

  /* ================= التخزين ================= */
  function loadState() {
    const storedProjects = safeParse(localStorage.getItem(LS_PROJECTS), []);
    projects = Array.isArray(storedProjects) ? storedProjects : [];
    projects = projects
      .filter(p => p && p.id && Array.isArray(p.blocks))
      .map(p => ({
        id: String(p.id),
        title: typeof p.title === 'string' ? p.title : '',
        author: typeof p.author === 'string' ? p.author : '',
        createdAt: Number(p.createdAt) || Date.now(),
        updatedAt: Number(p.updatedAt) || Date.now(),
        settings: mergeSettings(p.settings),
        blocks: p.blocks
          .filter(b => b && b.id && (b.type === 'h1' || b.type === 'h2' || b.type === 'p'))
          .map(b => ({ id: String(b.id), type: b.type, text: typeof b.text === 'string' ? b.text : '' }))
      }));
    projects.forEach(p => {
      if (!p.blocks.length) p.blocks = [{ id: uid(), type: 'p', text: '' }];
    });

    const storedApp = safeParse(localStorage.getItem(LS_APP), {});
    if (storedApp && typeof storedApp === 'object') {
      appPrefs = {
        apiKey: typeof storedApp.apiKey === 'string' ? storedApp.apiKey : '',
        model: typeof storedApp.model === 'string' && storedApp.model.trim() ? storedApp.model.trim() : 'whisper-1',
        baseUrl: typeof storedApp.baseUrl === 'string' && /^https?:\/\//i.test(storedApp.baseUrl) ? storedApp.baseUrl : DEFAULT_BASE,
        lang: typeof storedApp.lang === 'string' && storedApp.lang ? storedApp.lang : 'ar-SA'
      };
    }
  }

  function persistProjects() {
    try {
      localStorage.setItem(LS_PROJECTS, JSON.stringify(projects));
    } catch (err) {
      console.warn('تعذّر حفظ المشاريع', err);
    }
  }

  function persistApp() {
    try {
      localStorage.setItem(LS_APP, JSON.stringify(appPrefs));
    } catch (err) {
      console.warn('تعذّر حفظ الإعدادات', err);
    }
  }

  /* ================= الشاشات ================= */
  function showScreen(name) {
    $$('.screen').forEach(screen => {
      screen.classList.toggle('active', screen.id === 'screen-' + name);
    });
    if (name === 'home') renderHome();
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  }

  function openOverlay(target) {
    const el = typeof target === 'string' ? $(target) : target;
    if (!el) return;
    el.hidden = false;
  }

  function closeOverlay(target) {
    const el = typeof target === 'string' ? $(target) : target;
    if (!el) return;
    if (el.id === 'overlay-transcribe' && trAbort) {
      try { trAbort.abort(); } catch (err) { /* ignore */ }
      trAbort = null;
    }
    el.hidden = true;
  }

  function closeAllOverlays() {
    $$('.overlay').forEach(ov => closeOverlay(ov));
  }

  function toast(message, options) {
    const opts = options || {};
    const type = opts.type || 'info';
    const timeout = opts.timeout || 3400;
    const container = $('#toasts');
    if (!container) return;

    while (container.children.length >= 3) container.firstElementChild.remove();

    const el = document.createElement('div');
    el.className = 'toast ' + type;
    const mark = type === 'success' ? '✓' : type === 'error' ? '!' : 'i';
    el.innerHTML = '<span class="t-icon">' + mark + '</span><span></span>';
    el.lastElementChild.textContent = message;
    container.appendChild(el);

    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }, timeout);
  }

  function askConfirm(options) {
    const opts = options || {};
    $('#confirm-title').textContent = opts.title || 'تأكيد';
    $('#confirm-message').textContent = opts.message || '';
    $('#confirm-ok').textContent = opts.okText || 'تأكيد';
    $('#confirm-ok').className = 'btn ' + (opts.danger === false ? 'primary' : 'danger');
    confirmCallback = typeof opts.onConfirm === 'function' ? opts.onConfirm : null;
    openOverlay('#overlay-confirm');
  }

  /* ================= الرئيسية ================= */
  function renderHome() {
    const list = $('#projects-list');
    const count = $('#projects-count');
    if (!list || !count) return;

    count.textContent = projects.length
      ? projects.length + (projects.length === 1 ? ' مشروع' : ' مشاريع')
      : '';

    if (!projects.length) {
      list.innerHTML =
        '<div class="projects-empty">' +
          '<span class="pe-icon">' + ICONS.doc + '</span>' +
          '<strong>لا توجد مشاريع بعد</strong>' +
          '<p>أنشئ مشروعك الأول، وحدّد عنوان البحث وحجم الخطوط، ثم ابدأ الإملاء بصوتك.</p>' +
        '</div>';
      return;
    }

    list.innerHTML = projects.map(p => {
      const words = countWords(p);
      return (
        '<div class="project-card" role="button" tabindex="0" data-open="' + escAttr(p.id) + '">' +
          '<span class="pc-icon">' + ICONS.doc + '</span>' +
          '<div class="pc-main">' +
            '<strong>' + esc(p.title || 'بدون عنوان') + '</strong>' +
            '<span>' + esc(fmtDate(p.updatedAt)) + ' • ' + words + ' كلمة</span>' +
          '</div>' +
          '<button class="pc-del" type="button" data-del="' + escAttr(p.id) + '" aria-label="حذف المشروع">' + ICONS.trash + '</button>' +
        '</div>'
      );
    }).join('');
  }

  function requestDeleteProject(id) {
    const p = projects.find(item => item.id === id);
    if (!p) return;
    askConfirm({
      title: 'حذف المشروع؟',
      message: 'سيُحذف «' + (p.title || 'بدون عنوان') + '» وكل ما فيه نهائياً. لا يمكن التراجع عن هذه الخطوة.',
      okText: 'حذف',
      danger: true,
      onConfirm: () => {
        projects = projects.filter(item => item.id !== id);
        persistProjects();
        if (current && current.id === id) {
          current = null;
          currentTargetId = null;
          renderHome();
          showScreen('home');
        }
        renderHome();
        toast('تم حذف المشروع', { type: 'success' });
      }
    });
  }

  /* ================= معالج الإعداد ================= */
  function startWizard() {
    const base = projects[0] ? clone(projects[0].settings) : defaultSettings();
    wizard = {
      step: 0,
      draft: {
        title: '',
        author: '',
        settings: mergeSettings(base)
      }
    };
    fillSetupForm();
    wizardRender();
    showScreen('setup');
  }

  function fillSetupForm() {
    if (!wizard) return;
    const d = wizard.draft;
    const s = d.settings;

    $('#setup-title').value = d.title;
    $('#setup-author').value = d.author;
    $('#setup-title-error').hidden = true;

    $('#size-title').value = s.titleSize;
    $('#size-h1').value = s.h1Size;
    $('#size-h2').value = s.h2Size;
    $('#size-body').value = s.bodySize;
    updateSizeOutputs();

    $('#color-title').value = s.titleColor;
    $('#color-h1').value = s.h1Color;
    $('#color-h2').value = s.h2Color;
    $('#color-body').value = s.bodyColor;
    updateColorLabels();

    $('#font-family').value = s.fontFamily;
    $('#cmd-h1').value = s.commands.h1;
    $('#cmd-h2').value = s.commands.h2;
    $('#cmd-p').value = s.commands.p;
  }

  function updateSizeOutputs() {
    if (!wizard) return;
    const s = wizard.draft.settings;
    ['title', 'h1', 'h2', 'body'].forEach(key => {
      const out = $('.size-value[data-for="size-' + key + '"]');
      if (out) out.textContent = s[key + 'Size'] + ' pt';
    });
  }

  function updateColorLabels() {
    if (!wizard) return;
    const s = wizard.draft.settings;
    $('[data-hex="color-title"]').textContent = s.titleColor;
    $('[data-hex="color-h1"]').textContent = s.h1Color;
    $('[data-hex="color-h2"]').textContent = s.h2Color;
    $('[data-hex="color-body"]').textContent = s.bodyColor;
  }

  function wizardRender() {
    if (!wizard) return;
    const step = wizard.step;

    $$('#setup-form .step').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.step) === step);
    });

    $('#setup-step-label').textContent = (step + 1) + ' من 5';
    $('#setup-progress').style.width = (((step + 1) / 5) * 100) + '%';
    $('#setup-prev').disabled = step === 0;
    $('#setup-next').textContent = step === 4 ? 'ابدأ الكتابة' : 'التالي';
    $('#setup-scroll').scrollTop = 0;

    refreshStepPreview();
  }

  function refreshStepPreview() {
    if (!wizard) return;
    const d = wizard.draft;
    const s = d.settings;

    if (wizard.step === 1) {
      const box = $('#preview-sizes');
      if (box) box.innerHTML = previewMarkup(s, d);
      const tag = $('#preview-font-tag');
      if (tag) tag.textContent = s.fontFamily;
    }
    if (wizard.step === 2) {
      const box = $('#preview-colors');
      if (box) box.innerHTML = previewMarkup(s, d);
    }
    if (wizard.step === 4) {
      const box = $('#preview-final');
      if (box) box.innerHTML = previewMarkup(s, d);
      renderSetupSummary();
    }
  }

  function previewMarkup(settings, draft) {
    const s = settings;
    const title = (draft.title || '').trim() || SAMPLE.title;
    const author = (draft.author || '').trim();
    const stack = fontStack(s.fontFamily);
    const px = value => Math.round(value * 1.2);

    return (
      '<div style="font-family:' + escAttr(stack) + '">' +
        '<div class="dp-title" style="font-size:' + px(s.titleSize) + 'px;color:' + escAttr(s.titleColor) + '">' + esc(title) + '</div>' +
        '<div class="dp-author">' + (author ? 'إعداد: ' + esc(author) : 'إعداد: اسم الكاتب') + '</div>' +
        '<div class="dp-h1" style="font-size:' + px(s.h1Size) + 'px;color:' + escAttr(s.h1Color) + '">' + SAMPLE.h1 + '</div>' +
        '<div class="dp-p" style="font-size:' + px(s.bodySize) + 'px;color:' + escAttr(s.bodyColor) + '">' + SAMPLE.body + '</div>' +
        '<div class="dp-h2" style="font-size:' + px(s.h2Size) + 'px;color:' + escAttr(s.h2Color) + '">' + SAMPLE.h2 + '</div>' +
        '<div class="dp-p" style="font-size:' + px(s.bodySize) + 'px;color:' + escAttr(s.bodyColor) + '">تسعى هذه الدراسة إلى بيان أثر توظيف أدوات الذكاء الاصطناعي في تنمية مهارات البحث العلمي لدى الطلبة.</div>' +
      '</div>'
    );
  }

  function renderSetupSummary() {
    if (!wizard) return;
    const s = wizard.draft.settings;
    const author = wizard.draft.author.trim();
    const box = $('#setup-summary');
    if (!box) return;

    box.innerHTML =
      summaryRow('عنوان البحث', esc(wizard.draft.title.trim() || '—')) +
      summaryRow('الكاتب', esc(author || '—')) +
      summaryRow('الخط', esc(s.fontFamily)) +
      summaryRow('الأحجام', 'عنوان ' + s.titleSize + ' • رئيسي ' + s.h1Size + ' • ثانوي ' + s.h2Size + ' • نص ' + s.bodySize + ' pt') +
      summaryRow('الألوان',
        '<span class="summary-colors">' +
          '<i style="background:' + escAttr(s.titleColor) + '"></i>' +
          '<i style="background:' + escAttr(s.h1Color) + '"></i>' +
          '<i style="background:' + escAttr(s.h2Color) + '"></i>' +
          '<i style="background:' + escAttr(s.bodyColor) + '"></i>' +
        '</span>') +
      summaryRow('أوامر الصوت', esc('«' + s.commands.h1 + '» • «' + s.commands.h2 + '» • «' + s.commands.p + '»'));
  }

  function summaryRow(label, value) {
    return '<div class="summary-row"><span>' + esc(label) + '</span><span>' + value + '</span></div>';
  }

  function wizardNext() {
    if (!wizard) return;

    if (wizard.step === 0) {
      const title = $('#setup-title').value.trim();
      if (!title) {
        $('#setup-title-error').hidden = false;
        $('#setup-title').focus();
        return;
      }
      wizard.draft.title = title;
      wizard.draft.author = $('#setup-author').value.trim();
    }

    if (wizard.step === 4) {
      createProjectFromWizard();
      return;
    }

    wizard.step = clamp(wizard.step + 1, 0, 4);
    wizardRender();
  }

  function wizardPrev() {
    if (!wizard) return;
    wizard.step = clamp(wizard.step - 1, 0, 4);
    wizardRender();
  }

  function createProjectFromWizard() {
    if (!wizard) return;
    if (!wizard.draft.title.trim()) {
      wizard.step = 0;
      wizardRender();
      $('#setup-title-error').hidden = false;
      return;
    }

    const settings = mergeSettings(wizard.draft.settings);
    const project = {
      id: uid(),
      title: wizard.draft.title.trim(),
      author: wizard.draft.author.trim(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      settings,
      blocks: [{ id: uid(), type: 'p', text: '' }]
    };

    projects.unshift(project);
    persistProjects();
    wizard = null;

    openProject(project.id);
    toast('تم إنشاء المشروع. اضغط الميكروفون وابدأ الإملاء.', { type: 'success' });
  }

  /* ================= المحرر ================= */
  function openProject(id) {
    const project = projects.find(p => p.id === id);
    if (!project) return;

    if (rec.active) stopRecording();

    current = project;
    current.settings = mergeSettings(current.settings);
    if (!current.blocks.length) current.blocks = [{ id: uid(), type: 'p', text: '' }];
    currentTargetId = current.blocks[current.blocks.length - 1].id;

    $('#doc-title').value = current.title || '';
    renderAuthorLine();
    applyPaperStyle();
    renderBlocks();
    updateEditorHeader();
    updateStats();
    setSaveStatus('محفوظ');
    $('#lang-select').value = appPrefs.lang || 'ar-SA';
    $('#editor-scroll').scrollTop = 0;
    showScreen('editor');
  }

  function renderAuthorLine() {
    const el = $('#doc-author');
    if (!el) return;
    el.textContent = current && current.author ? 'إعداد: ' + current.author : '';
  }

  function applyPaperStyle() {
    if (!current) return;
    const s = current.settings;
    const paper = $('#paper');
    if (!paper) return;
    paper.style.setProperty('--doc-font', fontStack(s.fontFamily));
    paper.style.setProperty('--title-size', ptToPx(s.titleSize) + 'px');
    paper.style.setProperty('--title-color', s.titleColor);
    paper.style.setProperty('--h1-size', ptToPx(s.h1Size) + 'px');
    paper.style.setProperty('--h1-color', s.h1Color);
    paper.style.setProperty('--h2-size', ptToPx(s.h2Size) + 'px');
    paper.style.setProperty('--h2-color', s.h2Color);
    paper.style.setProperty('--body-size', ptToPx(s.bodySize) + 'px');
    paper.style.setProperty('--body-color', s.bodyColor);
  }

  function updateEditorHeader() {
    const label = $('#editor-title-label');
    if (label) label.textContent = current && current.title ? current.title : 'بحث جديد';
  }

  function placeholderFor(type) {
    if (type === 'h1') return 'عنوان رئيسي…';
    if (type === 'h2') return 'عنوان ثانوي…';
    return 'اكتب هنا أو استخدم الميكروفون…';
  }

  function typeLabel(type) {
    if (type === 'h1') return 'عنوان رئيسي';
    if (type === 'h2') return 'عنوان ثانوي';
    return 'نص عادي';
  }

  function blockMarkup(block, index) {
    const type = block.type;
    return (
      '<div class="block" data-id="' + escAttr(block.id) + '" data-type="' + type + '">' +
        '<div class="block-tools">' +
          '<div class="type-switch" role="group" aria-label="نوع المقطع">' +
            '<button type="button" class="type-btn' + (type === 'h1' ? ' active' : '') + '" data-act="type" data-type="h1">رئيسي</button>' +
            '<button type="button" class="type-btn' + (type === 'h2' ? ' active' : '') + '" data-act="type" data-type="h2">ثانوي</button>' +
            '<button type="button" class="type-btn' + (type === 'p' ? ' active' : '') + '" data-act="type" data-type="p">نص</button>' +
          '</div>' +
          '<div class="block-actions">' +
            '<button type="button" class="tool-btn" data-act="up" aria-label="تحريك لأعلى"' + (index === 0 ? ' disabled' : '') + '>' + ICONS.up + '</button>' +
            '<button type="button" class="tool-btn" data-act="down" aria-label="تحريك لأسفل"' + (index === current.blocks.length - 1 ? ' disabled' : '') + '>' + ICONS.down + '</button>' +
            '<button type="button" class="tool-btn del" data-act="del" aria-label="حذف المقطع">' + ICONS.trash + '</button>' +
          '</div>' +
        '</div>' +
        '<textarea class="block-input" rows="1" data-type="' + type + '" placeholder="' + escAttr(placeholderFor(type)) + '" aria-label="' + escAttr(typeLabel(type)) + '">' + esc(block.text) + '</textarea>' +
      '</div>'
    );
  }

  function renderBlocks() {
    if (!current) return;
    const container = $('#blocks');
    if (!container) return;
    container.innerHTML = current.blocks.map((block, index) => blockMarkup(block, index)).join('');
    $$('.block-input', container).forEach(autoResize);
    updateTypeChips();
    updateStats();
  }

  function autoResize(textarea) {
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = Math.max(28, textarea.scrollHeight) + 'px';
  }

  function blockEl(id) {
    return $('.block[data-id="' + id + '"]');
  }

  function getBlock(id) {
    if (!current) return null;
    return current.blocks.find(b => b.id === id) || null;
  }

  function insertAfterModel(id, type, text) {
    const block = { id: uid(), type, text: text || '' };
    const index = current.blocks.findIndex(b => b.id === id);
    if (index >= 0) current.blocks.splice(index + 1, 0, block);
    else current.blocks.push(block);
    return block;
  }

  function appendBlockModel(type, text) {
    const block = { id: uid(), type, text: text || '' };
    current.blocks.push(block);
    return block;
  }

  function refreshBlockDom(block) {
    const el = blockEl(block.id);
    if (!el) return;
    el.dataset.type = block.type;
    $$('.type-btn', el).forEach(btn => {
      btn.classList.toggle('active', btn.dataset.type === block.type);
    });
    const textarea = $('.block-input', el);
    if (textarea) {
      textarea.dataset.type = block.type;
      textarea.placeholder = placeholderFor(block.type);
      textarea.setAttribute('aria-label', typeLabel(block.type));
      if (textarea.value !== block.text) textarea.value = block.text;
      autoResize(textarea);
    }
  }

  function focusBlock(id, position) {
    const ta = $('.block[data-id="' + id + '"] .block-input');
    if (!ta) return;
    ta.focus({ preventScroll: true });
    const pos = position === 'end' || position == null ? ta.value.length : position;
    try { ta.setSelectionRange(pos, pos); } catch (err) { /* ignore */ }
    scrollToBlock(id);
  }

  function scrollToBlock(id) {
    const el = blockEl(id);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function updateTypeChips() {
    if (!current) return;
    const target = getBlock(currentTargetId) || current.blocks[current.blocks.length - 1];
    const type = target ? target.type : 'p';
    $$('#type-chips button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.type === type);
    });
  }

  function chooseType(type) {
    if (!current) return;
    clearHeadingTimer();

    let target = getBlock(currentTargetId);
    if (!target) target = current.blocks[current.blocks.length - 1];

    if (!target) {
      target = appendBlockModel('p');
      currentTargetId = target.id;
    }

    if (!target.text.trim()) {
      target.type = type;
      currentTargetId = target.id;
      refreshBlockDom(target);
      updateTypeChips();
      saveSoon();
      return;
    }

    const hadFocus = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('.block-input'));
    const block = insertAfterModel(target.id, type, '');
    currentTargetId = block.id;
    renderBlocks();
    scrollToBlock(block.id);
    if (hadFocus) focusBlock(block.id, 'end');
    saveSoon();
  }

  function splitBlockAtCursor(textarea) {
    const id = textarea.closest('.block').dataset.id;
    const block = getBlock(id);
    if (!block) return;
    const value = textarea.value;
    const pos = textarea.selectionStart;
    const before = value.slice(0, pos);
    const after = value.slice(pos);

    block.text = before;
    const newType = (block.type === 'h1' || block.type === 'h2') ? 'p' : block.type;
    const newBlock = insertAfterModel(block.id, newType, after);
    currentTargetId = newBlock.id;
    clearHeadingTimer();
    renderBlocks();
    focusBlock(newBlock.id, 0);
    saveSoon();
  }

  function setBlockType(id, type) {
    const block = getBlock(id);
    if (!block) return;
    block.type = type;
    currentTargetId = id;
    refreshBlockDom(block);
    updateTypeChips();
    clearHeadingTimer();
    saveSoon();
  }

  function moveBlock(id, direction) {
    if (!current) return;
    const index = current.blocks.findIndex(b => b.id === id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= current.blocks.length) return;
    const temp = current.blocks[index];
    current.blocks[index] = current.blocks[next];
    current.blocks[next] = temp;
    currentTargetId = id;
    renderBlocks();
    saveSoon();
  }

  function deleteBlock(id) {
    if (!current) return;
    const index = current.blocks.findIndex(b => b.id === id);
    if (index < 0) return;

    if (current.blocks.length === 1) {
      current.blocks[0].text = '';
      current.blocks[0].type = 'p';
      currentTargetId = current.blocks[0].id;
      renderBlocks();
      saveSoon();
      return;
    }

    current.blocks.splice(index, 1);
    if (!getBlock(currentTargetId)) {
      const fallback = current.blocks[Math.max(0, index - 1)] || current.blocks[0];
      currentTargetId = fallback.id;
    }
    renderBlocks();
    saveSoon();
  }

  function addBlock(type, focus) {
    if (!current) return;
    const typeToAdd = type || 'p';
    const target = getBlock(currentTargetId);
    const block = target ? insertAfterModel(target.id, typeToAdd, '') : appendBlockModel(typeToAdd, '');
    currentTargetId = block.id;
    renderBlocks();
    if (focus !== false) focusBlock(block.id, 'end');
    saveSoon();
  }

  function appendText(text) {
    if (!current) return;
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;

    let block = getBlock(currentTargetId);
    if (!block) {
      block = appendBlockModel('p', '');
      currentTargetId = block.id;
    }

    let separator = '';
    if (block.text && !/[\s(\[{«"']$/.test(block.text) && !/^[.,،;؛:!?؟)\]»"']/.test(clean)) {
      separator = ' ';
    }
    block.text += separator + clean;
    refreshBlockDom(block);
    scrollToBlock(block.id);
    updateStats();
  }

  /* ---------- أوامر العناوين ---------- */
  function normalizeWithMap(input) {
    const normMap = {
      'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا',
      'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه'
    };
    let norm = '';
    const map = [];
    let lastWasSpace = true;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/.test(ch)) continue;
      if (/\s/.test(ch)) {
        if (!lastWasSpace) {
          norm += ' ';
          map.push(i);
          lastWasSpace = true;
        }
        continue;
      }
      const normalized = normMap[ch] || ch;
      norm += normalized.toLowerCase();
      map.push(i);
      lastWasSpace = false;
    }
    if (norm.endsWith(' ')) {
      norm = norm.slice(0, -1);
      map.pop();
    }
    return { norm, map };
  }

  function findCommandMatches(text, settings) {
    const { norm, map } = normalizeWithMap(text);
    const commands = settings.commands || {};
    const matches = [];

    ['h1', 'h2', 'p'].forEach(type => {
      const phrase = normalizeWithMap(commands[type] || '').norm;
      if (!phrase) return;
      let from = 0;
      let index = norm.indexOf(phrase, from);
      while (index !== -1) {
        const start = map[index];
        const end = map[index + phrase.length - 1] + 1;
        matches.push({ type, start, end });
        from = index + phrase.length;
        index = norm.indexOf(phrase, from);
      }
    });

    matches.sort((a, b) => a.start - b.start || b.end - a.end);

    const cleaned = [];
    let lastEnd = -1;
    matches.forEach(match => {
      if (match.start >= lastEnd) {
        cleaned.push(match);
        lastEnd = match.end;
      }
    });
    return cleaned;
  }

  function splitByCommands(text, settings) {
    const matches = findCommandMatches(text, settings);
    if (!matches.length) return [{ type: null, text }];

    const segments = [];
    let pos = 0;
    matches.forEach(match => {
      if (match.start > pos) segments.push({ type: null, text: text.slice(pos, match.start) });
      segments.push({ type: match.type, text: '' });
      pos = match.end;
    });
    if (pos < text.length) segments.push({ type: null, text: text.slice(pos) });
    return segments;
  }

  function clearHeadingTimer() {
    if (headingTimer) {
      clearTimeout(headingTimer);
      headingTimer = null;
    }
  }

  function targetIsHeading() {
    const target = getBlock(currentTargetId);
    return !!(target && target.type !== 'p');
  }

  function splitHeadingChunk(text) {
    if (text.length <= 72) return { head: text, rest: '' };
    const punct = text.match(/^(.{1,110}?[.!؟?…:؛])\s+(.+)$/);
    if (punct) return { head: punct[1].trim(), rest: punct[2].trim() };
    const words = text.split(' ');
    if (words.length <= 8) return { head: text, rest: '' };
    return { head: words.slice(0, 8).join(' '), rest: words.slice(8).join(' ').trim() };
  }

  function ensureParagraphAfterHeading() {
    if (!current) return;
    const target = getBlock(currentTargetId);
    if (target && target.type !== 'p' && target.text.trim()) {
      const block = insertAfterModel(target.id, 'p', '');
      currentTargetId = block.id;
      renderBlocks();
      saveSoon();
    }
  }

  function scheduleHeadingExit() {
    clearHeadingTimer();
    if (!rec.active) return;
    const target = getBlock(currentTargetId);
    if (!target || target.type === 'p' || !target.text.trim()) return;
    const headingId = target.id;

    headingTimer = setTimeout(() => {
      headingTimer = null;
      if (!rec.active || currentTargetId !== headingId) return;
      const block = getBlock(headingId);
      if (!block || block.type === 'p' || !block.text.trim()) return;
      const next = insertAfterModel(block.id, 'p', '');
      currentTargetId = next.id;
      renderBlocks();
      scrollToBlock(next.id);
      updateTypeChips();
      saveSoon();
    }, 2900);
  }

  function handleDictation(text, source) {
    if (!current) return;
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;

    const segments = splitByCommands(clean, current.settings);
    const hasCommand = segments.some(seg => seg.type);

    if (!hasCommand) {
      if (source === 'upload') {
        const target = getBlock(currentTargetId);
        if (target && target.type !== 'p') {
          const block = insertAfterModel(target.id, 'p', '');
          currentTargetId = block.id;
        } else if (target && target.text.trim()) {
          const block = insertAfterModel(target.id, 'p', '');
          currentTargetId = block.id;
        }
        appendText(clean);
        renderBlocks();
        scrollToBlock(currentTargetId);
        saveSoon();
      } else {
        appendText(clean);
        scheduleHeadingExit();
      }
      updateStats();
      updateTypeChips();
      return;
    }

    segments.forEach(seg => {
      if (seg.type) {
        const base = getBlock(currentTargetId);
        if (base && !base.text.trim()) {
          base.type = seg.type;
          currentTargetId = base.id;
          refreshBlockDom(base);
        } else {
          const block = insertAfterModel(currentTargetId, seg.type, '');
          currentTargetId = block.id;
        }
        clearHeadingTimer();
      }

      const segmentText = seg.text.trim();
      if (!segmentText) return;

      if (source === 'upload' && targetIsHeading()) {
        const parts = splitHeadingChunk(segmentText);
        appendText(parts.head);
        if (parts.rest) {
          const block = insertAfterModel(currentTargetId, 'p', '');
          currentTargetId = block.id;
          appendText(parts.rest);
        }
      } else {
        appendText(segmentText);
      }
    });

    if (source === 'upload') {
      ensureParagraphAfterHeading();
    }

    renderBlocks();
    scrollToBlock(currentTargetId);
    updateStats();
    updateTypeChips();
    saveSoon();

    if (source === 'live') scheduleHeadingExit();
  }

  /* ================= التسجيل المباشر ================= */
  function startRecording() {
    if (!current) return;
    if (rec.active) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      startLiveRecognition(SpeechRecognition);
    } else {
      startMediaCapture();
    }
  }

  function startLiveRecognition(SpeechRecognition) {
    let recognition;
    try {
      recognition = new SpeechRecognition();
    } catch (err) {
      toast('تعذّر تشغيل الإملاء في هذا المتصفح. جرّب رفع ملف صوتي.', { type: 'error' });
      return;
    }

    recognition.lang = $('#lang-select').value || appPrefs.lang || 'ar-SA';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    rec.active = true;
    rec.mode = 'live';
    rec.recog = recognition;
    rec.stopRequested = false;
    rec.startedAt = Date.now();
    rec.hint = 'جارٍ الاستماع…';
    rec.media = null;

    recognition.onresult = onSpeechResult;
    recognition.onerror = onSpeechError;
    recognition.onend = onSpeechEnd;

    try {
      recognition.start();
    } catch (err) {
      rec.active = false;
      rec.mode = null;
      rec.recog = null;
      toast('تعذّر بدء الميكروفون. تأكد من السماح بالوصول.', { type: 'error' });
      return;
    }

    openRecordingUI();
  }

  function onSpeechResult(event) {
    if (!rec.active || rec.mode !== 'live') return;
    let interim = '';

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0] ? result[0].transcript : '';
      if (result.isFinal) {
        const text = transcript.trim();
        if (text) handleDictation(text, 'live');
      } else {
        interim += transcript + ' ';
      }
    }

    renderInterim(interim.trim());
  }

  function renderInterim(text) {
    const box = $('#interim');
    const target = $('#interim-text');
    if (!box || !target) return;
    if (!text) {
      box.hidden = true;
      target.textContent = '';
      return;
    }
    box.hidden = false;
    target.textContent = text.length > 240 ? '…' + text.slice(-240) : text;
  }

  function onSpeechError(event) {
    if (!rec.active || rec.mode !== 'live') return;
    const error = event.error;

    if (error === 'aborted' || error === 'no-speech') return;

    if (error === 'not-allowed' || error === 'service-not-allowed') {
      toast('لم يُسمح باستخدام الميكروفون. فعّل الإذن من إعدادات المتصفح.', { type: 'error', timeout: 5000 });
    } else if (error === 'audio-capture') {
      toast('لم يتم العثور على ميكروفون متاح.', { type: 'error' });
    } else if (error === 'network') {
      toast('تعذّر الاتصال بخدمة التعرف على الكلام. تحقق من الإنترنت أو استخدم رفع ملف صوتي.', { type: 'error', timeout: 5000 });
    } else if (error === 'language-not-supported') {
      toast('لغة الإملاء غير مدعومة في هذا الجهاز. جرّب لغة أخرى.', { type: 'error' });
    } else {
      toast('توقّف الإملاء بسبب خطأ في الصوت (' + error + ').', { type: 'error' });
    }

    stopRecording();
  }

  function onSpeechEnd() {
    if (rec.mode !== 'live') return;
    if (rec.active && !rec.stopRequested) {
      setTimeout(() => {
        if (rec.active && rec.mode === 'live' && rec.recog) {
          try { rec.recog.start(); } catch (err) { /* ignore */ }
        }
      }, 280);
    }
  }

  function openRecordingUI() {
    const dock = $('#capture-dock');
    if (dock) dock.classList.add('recording');
    const mic = $('#mic-btn');
    if (mic) mic.setAttribute('aria-label', 'إيقاف الإملاء');
    const label = $('#mic-label');
    if (label) label.textContent = 'إيقاف الإملاء';
    const status = $('#rec-status');
    if (status) status.textContent = 'تسجيل';
    updateTimer();
    if (rec.timer) clearInterval(rec.timer);
    rec.timer = setInterval(updateTimer, 500);
  }

  function updateTimer() {
    if (!rec.active) return;
    const seconds = Math.max(0, Math.floor((Date.now() - rec.startedAt) / 1000));
    const text = pad2(Math.floor(seconds / 60)) + ':' + pad2(seconds % 60);
    const sub = $('#mic-sub');
    if (sub) sub.textContent = text + ' • ' + (rec.hint || '');
  }

  function resetRecordingUI() {
    const dock = $('#capture-dock');
    if (dock) dock.classList.remove('recording');
    const mic = $('#mic-btn');
    if (mic) mic.setAttribute('aria-label', 'بدء الإملاء');
    const label = $('#mic-label');
    if (label) label.textContent = 'اضغط وابدأ الإملاء';
    const sub = $('#mic-sub');
    if (sub) sub.textContent = 'سيُكتب الكلام في المقطع المحدد';
    const status = $('#rec-status');
    if (status) status.textContent = 'جاهز';
    renderInterim('');
  }

  function stopRecording() {
    if (!rec.active) return;

    rec.active = false;
    rec.stopRequested = true;
    if (rec.timer) {
      clearInterval(rec.timer);
      rec.timer = null;
    }
    clearHeadingTimer();
    resetRecordingUI();

    if (rec.mode === 'live') {
      const recognition = rec.recog;
      rec.recog = null;
      rec.mode = null;
      try { if (recognition) recognition.abort(); } catch (err) { /* ignore */ }
      ensureParagraphAfterHeading();
      saveSoon();
    } else if (rec.mode === 'media') {
      const media = rec.media;
      if (!media) {
        rec.mode = null;
        return;
      }
      try {
        if (media.recorder && media.recorder.state !== 'inactive') media.recorder.stop();
        else handleMediaBlob();
      } catch (err) {
        handleMediaBlob();
      }
      try { media.stream.getTracks().forEach(track => track.stop()); } catch (err) { /* ignore */ }
    }
  }

  function startMediaCapture() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      toast('هذا المتصفح لا يدعم تسجيل الصوت. جرّب Chrome على أندرويد أو رفع ملف صوتي من جهاز آخر.', { type: 'error', timeout: 5000 });
      return;
    }

    const sub = $('#mic-sub');
    if (sub) sub.textContent = 'جارٍ طلب إذن الميكروفون…';

    navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
      const candidates = [
        'audio/mp4',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus'
      ];
      let mime = '';
      for (const type of candidates) {
        try {
          if (MediaRecorder.isTypeSupported(type)) { mime = type; break; }
        } catch (err) { /* ignore */ }
      }

      let recorder;
      try {
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      } catch (err) {
        stream.getTracks().forEach(track => track.stop());
        toast('تعذّر بدء مسجّل الصوت.', { type: 'error' });
        resetRecordingUI();
        return;
      }

      rec.active = true;
      rec.mode = 'media';
      rec.stopRequested = false;
      rec.startedAt = Date.now();
      rec.hint = 'سيُفرَّغ بعد الإيقاف عبر Whisper';
      rec.media = { recorder, stream, chunks: [], mime, done: false };

      recorder.ondataavailable = event => {
        if (event.data && event.data.size && rec.media) rec.media.chunks.push(event.data);
      };
      recorder.onstop = handleMediaBlob;
      recorder.onerror = () => {
        toast('حدث خطأ أثناء التسجيل.', { type: 'error' });
        stopRecording();
      };

      try {
        recorder.start(1000);
      } catch (err) {
        toast('تعذّر بدء التسجيل.', { type: 'error' });
        stream.getTracks().forEach(track => track.stop());
        rec.active = false;
        rec.mode = null;
        rec.media = null;
        resetRecordingUI();
        return;
      }

      openRecordingUI();
    }).catch(err => {
      resetRecordingUI();
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        toast('لم يُسمح بالوصول إلى الميكروفون. فعّل الإذن من إعدادات المتصفح.', { type: 'error', timeout: 5000 });
      } else if (err && err.name === 'NotFoundError') {
        toast('لم يتم العثور على ميكروفون.', { type: 'error' });
      } else {
        toast('تعذّر الوصول إلى الميكروفون.', { type: 'error' });
      }
    });
  }

  function handleMediaBlob() {
    const media = rec.media;
    if (!media || media.done) return;
    media.done = true;

    const blob = new Blob(media.chunks, { type: media.mime || 'audio/webm' });
    rec.media = null;
    rec.mode = null;

    if (!blob.size) {
      toast('لم يُسجَّل أي صوت. حاول مرة أخرى.', { type: 'error' });
      return;
    }

    const isMp4 = (media.mime || '').indexOf('mp4') !== -1;
    const isOgg = (media.mime || '').indexOf('ogg') !== -1;
    const ext = isMp4 ? 'm4a' : isOgg ? 'ogg' : 'webm';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const file = new File([blob], 'recording-' + stamp + '.' + ext, { type: blob.type || media.mime || 'audio/webm' });
    openTranscribeModal({ file, source: 'recording' });
  }

  /* ================= تفريغ الملفات الصوتية ================= */
  function openTranscribeModal(payload) {
    if (!current) return;
    pendingTranscription = payload;
    $('#tr-filename').textContent = payload.file.name || 'ملف صوتي';
    $('#tr-filesize').textContent = fmtSize(payload.file.size) + ' • ' + (payload.source === 'recording' ? 'تسجيل مباشر' : 'ملف مرفوع');
    $('#tr-key').value = appPrefs.apiKey || '';
    $('#tr-model').value = appPrefs.model || 'whisper-1';
    $('#tr-base').value = appPrefs.baseUrl || DEFAULT_BASE;
    $('#tr-lang').value = (appPrefs.lang || 'ar-SA').split('-')[0] || 'ar';
    $('#tr-remember').checked = true;
    $('#tr-error').hidden = true;
    $('#tr-error').textContent = '';
    $('#tr-progress').hidden = true;
    setTranscribeBusy(false);
    openOverlay('#overlay-transcribe');

    setTimeout(() => {
      if (!appPrefs.apiKey) $('#tr-key').focus();
    }, 280);
  }

  function setTranscribeBusy(busy) {
    const submit = $('#tr-submit');
    if (submit) {
      submit.disabled = busy;
      submit.textContent = busy ? 'جارٍ التفريغ…' : 'ابدأ التفريغ';
    }
    const progress = $('#tr-progress');
    if (progress) progress.hidden = !busy;
    const error = $('#tr-error');
    if (error && busy) error.hidden = true;
  }

  function startElapsedTimer() {
    stopElapsedTimer();
    trElapsed = 0;
    const el = $('#tr-elapsed');
    if (el) el.textContent = '0 ثانية';
    trElapsedTimer = setInterval(() => {
      trElapsed++;
      if (!el) return;
      if (trElapsed < 60) el.textContent = trElapsed + ' ثانية';
      else el.textContent = Math.floor(trElapsed / 60) + ' د ' + (trElapsed % 60) + ' ث';
    }, 1000);
  }

  function stopElapsedTimer() {
    if (trElapsedTimer) {
      clearInterval(trElapsedTimer);
      trElapsedTimer = null;
    }
  }

  async function handleTranscribeSubmit(event) {
    event.preventDefault();
    if (!pendingTranscription || !current) return;

    const file = pendingTranscription.file;
    const key = $('#tr-key').value.trim();
    const model = $('#tr-model').value.trim() || 'whisper-1';
    const base = ($('#tr-base').value.trim() || DEFAULT_BASE).replace(/\/+$/, '');
    const lang = $('#tr-lang').value;
    const remember = $('#tr-remember').checked;
    const errorBox = $('#tr-error');

    if (!key) {
      showTranscribeError('أدخل مفتاح OpenAI API أولاً. المفتاح مطلوب لتفريغ الملفات الصوتية.');
      $('#tr-key').focus();
      return;
    }
    if (!/^https?:\/\//i.test(base)) {
      showTranscribeError('عنوان الخدمة غير صالح. يجب أن يبدأ بـ https://');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      showTranscribeError('حجم الملف يتجاوز 25 ميغابايت. قسّم التسجيل إلى ملفات أصغر.');
      return;
    }

    appPrefs.apiKey = remember ? key : '';
    appPrefs.model = model;
    appPrefs.baseUrl = base;
    persistApp();

    if (!remember) appPrefs.apiKey = key;

    trAbort = new AbortController();
    const abortTimer = setTimeout(() => {
      if (trAbort) {
        try { trAbort.abort(); } catch (err) { /* ignore */ }
      }
    }, 240000);

    setTranscribeBusy(true);
    startElapsedTimer();
    const progressText = $('#tr-progress-text');
    if (progressText) progressText.textContent = 'جارٍ رفع الملف وتفريغه…';

    try {
      const text = await transcribeAudio({ file, key, base, model, lang, signal: trAbort.signal });
      clearTimeout(abortTimer);
      trAbort = null;
      stopElapsedTimer();

      if (!text) throw new Error('لم يُعثر على كلام واضح في الملف. جرّب ملفاً أوضح أو لغة أخرى.');

      appPrefs.apiKey = remember ? key : '';
      persistApp();

      pendingTranscription = null;
      setTranscribeBusy(false);
      closeOverlay('#overlay-transcribe');
      insertTranscript(text);
    } catch (err) {
      clearTimeout(abortTimer);
      trAbort = null;
      stopElapsedTimer();
      setTranscribeBusy(false);

      let message = 'تعذّر تفريغ الملف الصوتي.';
      if (err && err.name === 'AbortError') message = 'تم إلغاء التفريغ.';
      else if (err && err.message) message = err.message;
      showTranscribeError(message);
    }
  }

  function showTranscribeError(message) {
    const box = $('#tr-error');
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
  }

  async function transcribeAudio(options) {
    const form = new FormData();
    form.append('file', options.file, options.file.name || 'audio.webm');
    form.append('model', options.model || 'whisper-1');
    if (options.lang) form.append('language', options.lang);
    form.append('response_format', 'json');

    let response;
    try {
      response = await fetch(options.base + '/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + options.key },
        body: form,
        signal: options.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error('تعذّر الاتصال بخدمة التفريغ. تحقق من الإنترنت ومن أن الخدمة تسمح بالطلبات من المتصفح (CORS).');
    }

    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.json();
        detail = data && data.error && data.error.message ? data.error.message : '';
      } catch (err) { /* ignore */ }

      if (response.status === 401) throw new Error('مفتاح API غير صالح أو منتهي. تحقق من المفتاح وحاول مجدداً.');
      if (response.status === 403) throw new Error('المفتاح لا يملك صلاحية استخدام خدمة التفريغ.');
      if (response.status === 413) throw new Error('الملف الصوتي كبير جداً. الحد الأقصى 25 ميغابايت.');
      if (response.status === 429) throw new Error('تجاوزت حد الطلبات أو الرصيد. حاول لاحقاً أو تحقق من حسابك.');
      throw new Error(detail || 'فشل التفريغ (رمز ' + response.status + ').');
    }

    const data = await response.json();
    return String(data && data.text ? data.text : '').trim();
  }

  function paragraphsFromTranscript(text) {
    const cleaned = String(text || '').replace(/\r/g, '').trim();
    if (!cleaned) return [];

    let chunks = cleaned.split(/\n+/).map(part => part.trim()).filter(Boolean);

    if (chunks.length === 1 && chunks[0].length > 480) {
      chunks = groupSentences(chunks[0]);
    } else {
      chunks = chunks.flatMap(chunk => chunk.length > 900 ? groupSentences(chunk) : [chunk]);
    }

    return chunks.filter(Boolean);
  }

  function groupSentences(text) {
    const sentences = text.match(/[^.!؟?]+[.!؟?]+["»”']?|[^.!؟?]+$/g) || [text];
    const chunks = [];
    let buffer = '';
    sentences.forEach(sentence => {
      const s = sentence.trim();
      if (!s) return;
      if (buffer && (buffer.length + s.length + 1) > 420) {
        chunks.push(buffer);
        buffer = s;
      } else {
        buffer += (buffer ? ' ' : '') + s;
      }
    });
    if (buffer) chunks.push(buffer);
    return chunks;
  }

  function insertTranscript(text) {
    if (!current) return;
    const chunks = paragraphsFromTranscript(text);
    if (!chunks.length) {
      toast('لم يُعثر على نص قابل للإدراج.', { type: 'error' });
      return;
    }

    let target = getBlock(currentTargetId);
    if (!target) {
      target = appendBlockModel('p', '');
      currentTargetId = target.id;
    }
    if (target.type !== 'p') {
      const block = insertAfterModel(target.id, 'p', '');
      currentTargetId = block.id;
    }

    chunks.forEach(chunk => handleDictation(chunk, 'upload'));

    const last = getBlock(currentTargetId);
    if (last && last.type !== 'p') {
      const block = insertAfterModel(last.id, 'p', '');
      currentTargetId = block.id;
    }

    renderBlocks();
    scrollToBlock(currentTargetId);
    updateStats();
    updateTypeChips();
    saveSoon();
    toast('تم إدراج النص في المستند. راجع المقاطع وعدّل العناوين إن لزم.', { type: 'success', timeout: 4500 });
  }

  /* ================= الحفظ ================= */
  function setSaveStatus(text, saving) {
    const el = $('#save-status');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('saving', !!saving);
  }

  function saveSoon() {
    if (!current) return;
    setSaveStatus('جارٍ الحفظ…', true);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 420);
  }

  function saveNow() {
    if (!current) return;
    clearTimeout(saveTimer);
    saveTimer = null;

    const titleInput = $('#doc-title');
    if (titleInput) current.title = titleInput.value.trim();
    if (!current.title) current.title = '';

    current.updatedAt = Date.now();
    const index = projects.findIndex(p => p.id === current.id);
    if (index >= 0) projects[index] = current;
    else projects.unshift(current);

    projects.sort((a, b) => b.updatedAt - a.updatedAt);
    persistProjects();

    setSaveStatus('محفوظ');
    updateEditorHeader();
  }

  function updateStats() {
    const el = $('#word-count');
    if (el) el.textContent = countWords(current) + ' كلمة';
  }

  function goHome() {
    if (rec.active) stopRecording();
    saveNow();
    closeAllOverlays();
    current = null;
    currentTargetId = null;
    showScreen('home');
  }

  /* ================= إعدادات المستند ================= */
  function openDocSettings() {
    if (!current) return;
    const s = current.settings;
    const fontOptions = Object.keys(FONT_STACKS).map(name =>
      '<option value="' + escAttr(name) + '"' + (name === s.fontFamily ? ' selected' : '') + '>' + esc(name) + '</option>'
    ).join('');

    $('#doc-settings-body').innerHTML =
      '<form id="doc-settings-form">' +
        '<div class="settings-group">' +
          '<h4>أحجام الخطوط</h4>' +
          '<div class="settings-grid">' +
            miniNumber('ds-title-size', 'عنوان المستند', s.titleSize, 12, 48) +
            miniNumber('ds-h1-size', 'العنوان الرئيسي', s.h1Size, 10, 40) +
            miniNumber('ds-h2-size', 'العنوان الثانوي', s.h2Size, 9, 36) +
            miniNumber('ds-body-size', 'النص العادي', s.bodySize, 8, 30) +
          '</div>' +
        '</div>' +
        '<div class="settings-group">' +
          '<h4>الألوان</h4>' +
          '<div class="settings-grid">' +
            miniColor('ds-title-color', 'عنوان المستند', s.titleColor) +
            miniColor('ds-h1-color', 'العنوان الرئيسي', s.h1Color) +
            miniColor('ds-h2-color', 'العنوان الثانوي', s.h2Color) +
            miniColor('ds-body-color', 'النص العادي', s.bodyColor) +
          '</div>' +
        '</div>' +
        '<div class="settings-group">' +
          '<h4>الخط وأوامر الصوت</h4>' +
          '<label class="field"><span>نوع الخط</span><select id="ds-font">' + fontOptions + '</select></label>' +
          '<div class="settings-grid">' +
            '<label class="mini-field">عبارة العنوان الرئيسي<input id="ds-cmd-h1" type="text" maxlength="40" value="' + escAttr(s.commands.h1) + '"></label>' +
            '<label class="mini-field">عبارة العنوان الثانوي<input id="ds-cmd-h2" type="text" maxlength="40" value="' + escAttr(s.commands.h2) + '"></label>' +
            '<label class="mini-field">عبارة النص العادي<input id="ds-cmd-p" type="text" maxlength="40" value="' + escAttr(s.commands.p) + '"></label>' +
          '</div>' +
        '</div>' +
        '<div class="sheet-actions">' +
          '<button type="button" class="btn ghost" data-close>إلغاء</button>' +
          '<button type="submit" class="btn primary">حفظ التغييرات</button>' +
        '</div>' +
      '</form>';

    const form = $('#doc-settings-form');
    form.addEventListener('submit', event => {
      event.preventDefault();
      const updated = mergeSettings({
        ...current.settings,
        titleSize: clampInt($('#ds-title-size').value, 12, 48, current.settings.titleSize),
        h1Size: clampInt($('#ds-h1-size').value, 10, 40, current.settings.h1Size),
        h2Size: clampInt($('#ds-h2-size').value, 9, 36, current.settings.h2Size),
        bodySize: clampInt($('#ds-body-size').value, 8, 30, current.settings.bodySize),
        titleColor: $('#ds-title-color').value,
        h1Color: $('#ds-h1-color').value,
        h2Color: $('#ds-h2-color').value,
        bodyColor: $('#ds-body-color').value,
        fontFamily: $('#ds-font').value,
        commands: {
          h1: $('#ds-cmd-h1').value,
          h2: $('#ds-cmd-h2').value,
          p: $('#ds-cmd-p').value
        }
      });

      current.settings = updated;
      applyPaperStyle();
      renderBlocks();
      saveSoon();
      closeOverlay('#overlay-doc-settings');
      toast('تم تحديث تنسيق المستند', { type: 'success' });
    });

    openOverlay('#overlay-doc-settings');
  }

  function miniNumber(id, label, value, min, max) {
    return '<label class="mini-field">' + esc(label) +
      '<input id="' + id + '" type="number" min="' + min + '" max="' + max + '" step="1" value="' + value + '">' +
    '</label>';
  }

  function miniColor(id, label, value) {
    return '<label class="mini-color"><span>' + esc(label) + '</span>' +
      '<input id="' + id + '" type="color" value="' + escAttr(value) + '" aria-label="' + escAttr(label) + '">' +
    '</label>';
  }

  /* ================= إعدادات التطبيق ================= */
  function openAppSettings() {
    $('#app-key').value = appPrefs.apiKey || '';
    $('#app-model').value = appPrefs.model || 'whisper-1';
    $('#app-base').value = appPrefs.baseUrl || DEFAULT_BASE;
    $('#app-lang').value = appPrefs.lang || 'ar-SA';
    $('#install-app').hidden = !installPrompt;
    openOverlay('#overlay-app-settings');
  }

  function handleAppSettingsSave(event) {
    event.preventDefault();
    const key = $('#app-key').value.trim();
    const model = $('#app-model').value.trim() || 'whisper-1';
    const base = ($('#app-base').value.trim() || DEFAULT_BASE).replace(/\/+$/, '');
    const lang = $('#app-lang').value || 'ar-SA';

    if (!/^https?:\/\//i.test(base)) {
      toast('عنوان خدمة التفريغ غير صالح. يجب أن يبدأ بـ https://', { type: 'error' });
      return;
    }

    appPrefs = { apiKey: key, model, baseUrl: base, lang };
    persistApp();
    const langSelect = $('#lang-select');
    if (langSelect) langSelect.value = lang;
    closeOverlay('#overlay-app-settings');
    toast('تم حفظ إعدادات التطبيق', { type: 'success' });
  }

  /* ================= التصدير ================= */
  function openExport() {
    if (!current) return;
    if (rec.active) {
      toast('أوقف التسجيل أولاً ثم صدّر الملف.', { type: 'info' });
      return;
    }
    const s = current.settings;
    const counts = { h1: 0, h2: 0, p: 0 };
    current.blocks.forEach(block => { counts[block.type] += 1; });

    $('#export-filename').value = sanitizeFileBase(current.title || 'بحث');
    $('#export-author').checked = !!current.author;
    $('#export-author').closest('.check-row').hidden = !current.author;
    $('#export-summary').innerHTML =
      summaryRow('العنوان', esc(current.title || 'بدون عنوان')) +
      summaryRow('المقاطع', counts.h1 + ' رئيسي • ' + counts.h2 + ' ثانوي • ' + counts.p + ' نص') +
      summaryRow('الكلمات', countWords(current) + ' كلمة') +
      summaryRow('الخط', esc(s.fontFamily) + ' — ' + s.bodySize + ' pt') +
      summaryRow('الاتجاه', 'عربي RTL مع دعم الفرنسية');

    $('#export-error').hidden = true;
    $('#export-progress').hidden = true;
    $('#export-submit').disabled = false;
    $('#export-submit').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path></svg> تنزيل ملف Word';
    openOverlay('#overlay-export');
  }

  async function handleExportSubmit(event) {
    event.preventDefault();
    if (!current) return;

    const filename = sanitizeFileBase($('#export-filename').value || current.title || 'بحث');
    const includeAuthor = $('#export-author').checked;
    const errorBox = $('#export-error');
    const submit = $('#export-submit');
    const progress = $('#export-progress');

    if (errorBox) errorBox.hidden = true;
    if (submit) submit.disabled = true;
    if (progress) progress.hidden = false;

    try {
      await new Promise(resolve => setTimeout(resolve, 40));
      const blob = await buildDocx(current, { includeAuthor });
      downloadBlob(blob, filename + '.docx');
      closeOverlay('#overlay-export');
      toast('تم تنزيل ملف Word بنجاح.', { type: 'success' });
    } catch (err) {
      console.error(err);
      if (errorBox) {
        errorBox.textContent = err && err.message ? err.message : 'تعذّر إنشاء ملف Word.';
        errorBox.hidden = false;
      }
    } finally {
      if (submit) submit.disabled = false;
      if (progress) progress.hidden = true;
    }
  }

  function hexColor(value) {
    const v = String(value || '').replace('#', '');
    return /^[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : '000000';
  }

  const ARABIC_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  const LATIN_CHAR = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/;

  function splitBidiRuns(text) {
    const runs = [];
    let currentRun = null;
    for (const ch of String(text || '')) {
      const isLatin = LATIN_CHAR.test(ch);
      const isArabic = ARABIC_CHAR.test(ch);
      if (isLatin || isArabic) {
        if (currentRun && currentRun.latin !== isLatin) {
          runs.push(currentRun);
          currentRun = null;
        }
        if (!currentRun) currentRun = { text: '', latin: isLatin };
        currentRun.text += ch;
      } else if (currentRun) {
        currentRun.text += ch;
      } else {
        currentRun = { text: ch, latin: false };
      }
    }
    if (currentRun) runs.push(currentRun);
    return runs.length ? runs : [{ text: '', latin: false }];
  }

  async function buildDocx(project, options) {
    const lib = window.docx;
    if (!lib) throw new Error('مكتبة إنشاء Word لم تُحمَّل. أعد تحميل الصفحة وحاول مجدداً.');

    const {
      Document, Packer, Paragraph, TextRun, AlignmentType,
      Footer, PageNumber, HeadingLevel
    } = lib;

    const s = project.settings;
    const font = s.fontFamily || 'Traditional Arabic';
    const half = pt => Math.round(Number(pt) * 2);

    const runsFor = (text, size, color, bold) => {
      return splitBidiRuns(text).map(run => new TextRun({
        text: run.text,
        font,
        size: half(size),
        sizeComplexScript: half(size),
        color: hexColor(color),
        bold: !!bold,
        boldComplexScript: !!bold,
        rightToLeft: !run.latin
      }));
    };

    const children = [];
    const title = (project.title || '').trim() || 'بحث بدون عنوان';

    children.push(new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: project.author && options.includeAuthor ? 100 : 280, line: 300 },
      children: runsFor(title, s.titleSize, s.titleColor, true)
    }));

    if (project.author && options.includeAuthor) {
      children.push(new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { after: 320 },
        children: runsFor('إعداد: ' + project.author, s.bodySize, '#5F6A65', false)
      }));
    }

    project.blocks.forEach(block => {
      const text = (block.text || '').trim();
      if (!text) return;

      if (block.type === 'h1') {
        children.push(new Paragraph({
          heading: HeadingLevel.HEADING_1,
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          keepNext: true,
          spacing: { before: 300, after: 110, line: 340 },
          children: runsFor(text, s.h1Size, s.h1Color, true)
        }));
      } else if (block.type === 'h2') {
        children.push(new Paragraph({
          heading: HeadingLevel.HEADING_2,
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          keepNext: true,
          spacing: { before: 220, after: 90, line: 340 },
          children: runsFor(text, s.h2Size, s.h2Color, true)
        }));
      } else {
        children.push(new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: { after: 140, line: 360 },
          children: runsFor(text, s.bodySize, s.bodyColor, false)
        }));
      }
    });

    if (!children.length) {
      children.push(new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, children: runsFor(' ', s.bodySize, s.bodyColor, false) }));
    }

    const footer = new Footer({
      children: [
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              children: [PageNumber.CURRENT],
              font,
              size: 18,
              color: '8A948F',
              rightToLeft: false
            })
          ]
        })
      ]
    });

    const doc = new Document({
      creator: project.author || 'قلم',
      title,
      description: 'أُنشئ بواسطة تطبيق قلم',
      styles: {
        default: {
          document: {
            run: {
              font,
              size: half(s.bodySize),
              color: hexColor(s.bodyColor),
              rightToLeft: true
            },
            paragraph: {
              bidirectional: true,
              alignment: AlignmentType.RIGHT,
              spacing: { line: 360, after: 120 }
            }
          }
        }
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1418, right: 1418, bottom: 1418, left: 1418 }
            }
          },
          footers: { default: footer },
          children
        }
      ]
    });

    return Packer.toBlob(doc);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function exportTxt() {
    if (!current) return;
    const lines = [];
    if (current.title) lines.push(current.title);
    if (current.author) lines.push('إعداد: ' + current.author);
    lines.push('');
    current.blocks.forEach(block => {
      const text = (block.text || '').trim();
      if (!text) return;
      if (block.type === 'h1' || block.type === 'h2') {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(text);
        lines.push('');
      } else {
        lines.push(text);
        lines.push('');
      }
    });
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, sanitizeFileBase(current.title || 'بحث') + '.txt');
    closeOverlay('#overlay-menu');
    toast('تم تنزيل النص العادي.', { type: 'success' });
  }

  /* ================= الأحداث ================= */
  function bindEvents() {
    /* --- الرئيسية --- */
    $('#btn-new').addEventListener('click', startWizard);
    $('#home-settings').addEventListener('click', openAppSettings);
    $('#home-help').addEventListener('click', () => openOverlay('#overlay-help'));

    $('#projects-list').addEventListener('click', event => {
      const del = event.target.closest('[data-del]');
      if (del) {
        event.stopPropagation();
        requestDeleteProject(del.dataset.del);
        return;
      }
      const card = event.target.closest('[data-open]');
      if (card) openProject(card.dataset.open);
    });
    $('#projects-list').addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const card = event.target.closest('[data-open]');
      if (card) {
        event.preventDefault();
        openProject(card.dataset.open);
      }
    });

    /* --- الإعداد --- */
    $('#setup-close').addEventListener('click', () => {
      if (wizard && (wizard.draft.title.trim() || wizard.draft.author.trim())) {
        askConfirm({
          title: 'مغادرة الإعداد؟',
          message: 'لن تُحفظ تفاصيل المشروع الجديد إذا غادرت الآن.',
          okText: 'مغادرة',
          danger: false,
          onConfirm: () => {
            wizard = null;
            showScreen('home');
          }
        });
      } else {
        wizard = null;
        showScreen('home');
      }
    });
    $('#setup-next').addEventListener('click', wizardNext);
    $('#setup-prev').addEventListener('click', wizardPrev);
    $('#setup-form').addEventListener('submit', event => {
      event.preventDefault();
      wizardNext();
    });

    $('#setup-title').addEventListener('input', event => {
      if (!wizard) return;
      wizard.draft.title = event.target.value;
      if (event.target.value.trim()) $('#setup-title-error').hidden = true;
    });
    $('#setup-author').addEventListener('input', event => {
      if (wizard) wizard.draft.author = event.target.value;
    });

    const sizeMap = {
      'size-title': 'titleSize',
      'size-h1': 'h1Size',
      'size-h2': 'h2Size',
      'size-body': 'bodySize'
    };
    Object.keys(sizeMap).forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        if (!wizard) return;
        wizard.draft.settings[sizeMap[id]] = clampInt(el.value, 8, 48, wizard.draft.settings[sizeMap[id]]);
        updateSizeOutputs();
        refreshStepPreview();
      });
    });

    const colorMap = {
      'color-title': 'titleColor',
      'color-h1': 'h1Color',
      'color-h2': 'h2Color',
      'color-body': 'bodyColor'
    };
    Object.keys(colorMap).forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        if (!wizard) return;
        wizard.draft.settings[colorMap[id]] = normalizeHex(el.value, wizard.draft.settings[colorMap[id]]);
        updateColorLabels();
        refreshStepPreview();
      });
    });

    $('#font-family').addEventListener('change', event => {
      if (!wizard) return;
      wizard.draft.settings.fontFamily = event.target.value;
      refreshStepPreview();
    });

    const cmdMap = { 'cmd-h1': 'h1', 'cmd-h2': 'h2', 'cmd-p': 'p' };
    Object.keys(cmdMap).forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        if (!wizard) return;
        wizard.draft.settings.commands[cmdMap[id]] = el.value;
      });
    });

    $('#reset-commands').addEventListener('click', () => {
      if (!wizard) return;
      wizard.draft.settings.commands = { ...DEFAULT_COMMANDS };
      $('#cmd-h1').value = DEFAULT_COMMANDS.h1;
      $('#cmd-h2').value = DEFAULT_COMMANDS.h2;
      $('#cmd-p').value = DEFAULT_COMMANDS.p;
      toast('تمت استعادة أوامر الصوت الافتراضية.', { type: 'info' });
    });

    /* --- المحرر --- */
    $('#editor-back').addEventListener('click', goHome);
    $('#editor-export').addEventListener('click', openExport);
    $('#editor-menu').addEventListener('click', () => {
      if (!current) return;
      $('#menu-title').textContent = current.title || 'مستند بدون عنوان';
      openOverlay('#overlay-menu');
    });

    $('#doc-title').addEventListener('input', event => {
      if (!current) return;
      current.title = event.target.value;
      updateEditorHeader();
      updateStats();
      saveSoon();
    });

    $('#add-block').addEventListener('click', () => addBlock('p', true));

    $('#type-chips').addEventListener('click', event => {
      const btn = event.target.closest('button[data-type]');
      if (btn) chooseType(btn.dataset.type);
    });

    $('#mic-btn').addEventListener('click', () => {
      if (rec.active) stopRecording();
      else startRecording();
    });

    $('#upload-btn').addEventListener('click', () => {
      if (rec.active) {
        toast('أوقف التسجيل الحالي أولاً ثم ارفع ملفاً.', { type: 'info' });
        return;
      }
      $('#file-input').click();
    });

    $('#file-input').addEventListener('change', event => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      if (!file.size) {
        toast('الملف فارغ. اختر ملفاً صوتياً آخر.', { type: 'error' });
        return;
      }
      if (file.size > MAX_AUDIO_BYTES) {
        toast('حجم الملف يتجاوز 25 ميغابايت. قسّمه إلى ملفات أصغر.', { type: 'error', timeout: 5000 });
        return;
      }
      openTranscribeModal({ file, source: 'upload' });
    });

    $('#lang-select').addEventListener('change', event => {
      appPrefs.lang = event.target.value || 'ar-SA';
      persistApp();
      if (rec.active && rec.mode === 'live') {
        toast('ستُطبَّق اللغة الجديدة عند إعادة تشغيل الإملاء.', { type: 'info' });
      }
    });

    /* --- كتل النص --- */
    const blocks = $('#blocks');

    blocks.addEventListener('input', event => {
      const textarea = event.target.closest('.block-input');
      if (!textarea || !current) return;
      const block = getBlock(textarea.closest('.block').dataset.id);
      if (!block) return;
      block.text = textarea.value;
      currentTargetId = block.id;
      autoResize(textarea);
      updateTypeChips();
      updateStats();
      clearHeadingTimer();
      saveSoon();
    });

    blocks.addEventListener('focusin', event => {
      const textarea = event.target.closest('.block-input');
      if (!textarea) return;
      currentTargetId = textarea.closest('.block').dataset.id;
      updateTypeChips();
      clearHeadingTimer();
    });

    blocks.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        const textarea = event.target.closest('.block-input');
        if (!textarea) return;
        event.preventDefault();
        splitBlockAtCursor(textarea);
        return;
      }

      if (event.key === 'Backspace' && !event.isComposing) {
        const textarea = event.target.closest('.block-input');
        if (!textarea) return;
        if (textarea.value === '' && textarea.selectionStart === 0) {
          const id = textarea.closest('.block').dataset.id;
          if (current.blocks.length > 1) {
            event.preventDefault();
            const index = current.blocks.findIndex(b => b.id === id);
            const prev = current.blocks[index - 1] || current.blocks[index + 1];
            deleteBlock(id);
            if (prev) focusBlock(prev.id, 'end');
          }
        }
      }
    });

    blocks.addEventListener('click', event => {
      const button = event.target.closest('[data-act]');
      if (!button) return;
      const id = button.closest('.block').dataset.id;
      const action = button.dataset.act;
      if (action === 'type') setBlockType(id, button.dataset.type);
      else if (action === 'up') moveBlock(id, -1);
      else if (action === 'down') moveBlock(id, 1);
      else if (action === 'del') deleteBlock(id);
    });

    /* --- قائمة المستند --- */
    $('#overlay-menu').addEventListener('click', event => {
      const item = event.target.closest('[data-menu]');
      if (!item) return;
      const action = item.dataset.menu;
      closeOverlay('#overlay-menu');
      if (action === 'export') openExport();
      else if (action === 'txt') exportTxt();
      else if (action === 'doc-settings') openDocSettings();
      else if (action === 'app-settings') openAppSettings();
      else if (action === 'help') openOverlay('#overlay-help');
      else if (action === 'delete' && current) {
        const id = current.id;
        const title = current.title || 'بدون عنوان';
        askConfirm({
          title: 'حذف المشروع؟',
          message: 'سيُحذف «' + title + '» وكل ما فيه نهائياً.',
          okText: 'حذف',
          danger: true,
          onConfirm: () => {
            projects = projects.filter(p => p.id !== id);
            persistProjects();
            current = null;
            currentTargetId = null;
            showScreen('home');
            toast('تم حذف المشروع', { type: 'success' });
          }
        });
      }
    });

    /* --- التفريغ --- */
    $('#transcribe-form').addEventListener('submit', handleTranscribeSubmit);
    $('#tr-reveal').addEventListener('click', () => {
      const input = $('#tr-key');
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      $('#tr-reveal').textContent = isPassword ? 'إخفاء' : 'إظهار';
    });
    $('#tr-remember').addEventListener('change', event => {
      if (!event.target.checked) appPrefs.apiKey = '';
    });

    /* --- التصدير --- */
    $('#export-form').addEventListener('submit', handleExportSubmit);

    /* --- إعدادات التطبيق --- */
    $('#app-settings-form').addEventListener('submit', handleAppSettingsSave);
    $('#app-reveal').addEventListener('click', () => {
      const input = $('#app-key');
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      $('#app-reveal').textContent = isPassword ? 'إخفاء' : 'إظهار';
    });

    /* --- تأكيد --- */
    $('#confirm-cancel').addEventListener('click', () => {
      confirmCallback = null;
      closeOverlay('#overlay-confirm');
    });
    $('#confirm-ok').addEventListener('click', () => {
      const callback = confirmCallback;
      confirmCallback = null;
      closeOverlay('#overlay-confirm');
      if (callback) callback();
    });

    /* --- النوافذ --- */
    $$('.overlay').forEach(overlay => {
      overlay.addEventListener('click', event => {
        if (event.target === overlay) {
          closeOverlay(overlay);
          return;
        }
        const closer = event.target.closest('[data-close]');
        if (closer) closeOverlay(closer.closest('.overlay'));
      });
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        const open = $$('.overlay').filter(ov => !ov.hidden).pop();
        if (open) closeOverlay(open);
      }
    });

    /* --- التثبيت --- */
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      installPrompt = event;
      $('#install-app').hidden = false;
    });
    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      $('#install-app').hidden = true;
      toast('تم تثبيت قلم على جهازك.', { type: 'success' });
    });
    $('#install-app').addEventListener('click', async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      try { await installPrompt.userChoice; } catch (err) { /* ignore */ }
      installPrompt = null;
      $('#install-app').hidden = true;
    });

    /* --- الحفظ عند الإغلاق --- */
    window.addEventListener('beforeunload', () => {
      if (current) {
        try { saveNow(); } catch (err) { /* ignore */ }
      }
    });
    window.addEventListener('pagehide', () => {
      if (current) {
        try { saveNow(); } catch (err) { /* ignore */ }
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && rec.active) {
        try { stopRecording(); } catch (err) { /* ignore */ }
      }
    });
  }

  /* ================= الإقلاع ================= */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .then(reg => reg.update().catch(() => { /* ignore */ }))
        .catch(() => { /* ignore */ });
    });
  }

  function handleLaunchAction() {
    let action = '';
    try {
      action = new URLSearchParams(location.search).get('action') || '';
    } catch (err) {
      action = '';
    }
    if (action) {
      try { history.replaceState(null, '', location.pathname); } catch (err) { /* ignore */ }
    }
    if (action === 'new') startWizard();
  }

  function init() {
    loadState();
    bindEvents();
    renderHome();
    showScreen('home');
    handleLaunchAction();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
