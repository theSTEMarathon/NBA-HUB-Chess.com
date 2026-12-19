// Board themes. The board takes its colours from CSS variables, so a theme is
// just a set of values for them. The choice is saved in this browser.
//
// This file is loaded in the <head> so the saved colours are on the board from
// the very first paint. The picker is wired up once the page has loaded.
(() => {
  'use strict';

  const KEY = 'nbaChessBoardTheme';

  // "court" is the original look. It keeps the wooden frame from style.css.
  const THEMES = [
    { id: 'court', name: 'Court blue', light: '#efd9b1', dark: '#4d80ab' },
    { id: 'walnut', name: 'Walnut', light: '#f0d9b5', dark: '#b58863' },
    { id: 'tournament', name: 'Tournament', light: '#eeeed2', dark: '#769656' },
    { id: 'ice', name: 'Ice', light: '#e3e9ee', dark: '#8ca2ad' },
    { id: 'violet', name: 'Violet', light: '#ece4f4', dark: '#8c78b8' },
    { id: 'sunset', name: 'Sunset', light: '#fbe3c8', dark: '#d9774a' },
    { id: 'rose', name: 'Rose', light: '#fbe6ee', dark: '#d07a9d' },
    { id: 'graphite', name: 'Graphite', light: '#d9dadc', dark: '#6b7079' }
  ];
  const DEFAULT_ID = 'court';
  const HEX = /^#[0-9a-f]{6}$/i;

  const root = document.documentElement;
  const find = id => THEMES.find(theme => theme.id === id);

  /* ---------- colour helpers ---------- */

  const channels = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const toHex = list => '#' + list.map(value => Math.round(value).toString(16).padStart(2, '0')).join('');

  // Move a colour towards black (amount > 0) by that fraction.
  const darken = (hex, amount) => toHex(channels(hex).map(value => value * (1 - amount)));

  function luminance(hex) {
    const [r, g, b] = channels(hex).map(value => {
      const unit = value / 255;
      return unit <= 0.03928 ? unit / 12.92 : Math.pow((unit + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(first, second) {
    const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  }

  /* ---------- saving ---------- */

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && saved.id === 'custom' && HEX.test(saved.light) && HEX.test(saved.dark)) return saved;
      if (saved && find(saved.id)) return { id: saved.id };
    } catch (error) {
      // Private windows can refuse storage. The default theme is fine then.
    }
    return { id: DEFAULT_ID };
  }

  function save(choice) {
    try {
      localStorage.setItem(KEY, JSON.stringify(choice));
    } catch (error) {
      // The theme still applies for this visit.
    }
  }

  /* ---------- applying ---------- */

  const VARIABLES = ['--board-light', '--board-dark', '--board-frame', '--board-edge', '--coord-on-light', '--coord-on-dark'];

  function colours(choice) {
    return choice.id === 'custom' ? choice : find(choice.id) || find(DEFAULT_ID);
  }

  function apply(choice) {
    const { light, dark } = colours(choice);
    if (choice.id === DEFAULT_ID) {
      // Back to the values written in style.css, wooden frame included.
      VARIABLES.forEach(name => root.style.removeProperty(name));
    } else {
      root.style.setProperty('--board-light', light);
      root.style.setProperty('--board-dark', dark);
      root.style.setProperty('--board-frame', darken(dark, 0.55));
      root.style.setProperty('--board-edge', darken(dark, 0.25));
      root.style.setProperty('--coord-on-light', darken(dark, 0.2));
      root.style.setProperty('--coord-on-dark', light);
    }
    root.dataset.boardTheme = choice.id;
  }

  let current = load();
  apply(current);

  /* ---------- picker ---------- */

  function start() {
    const picker = document.getElementById('themePicker');
    if (!picker) return;
    const list = document.getElementById('themeList');
    const name = document.getElementById('themeName');
    const preview = document.getElementById('themePreview');
    const note = document.getElementById('themeNote');
    const lightInput = document.getElementById('customLight');
    const darkInput = document.getElementById('customDark');
    const buttons = new Map();

    THEMES.forEach(theme => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-option';
      button.setAttribute('aria-pressed', 'false');
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.setProperty('--l', theme.light);
      swatch.style.setProperty('--d', theme.dark);
      const label = document.createElement('span');
      label.textContent = theme.name;
      button.append(swatch, label);
      button.addEventListener('click', () => choose({ id: theme.id }));
      list.append(button);
      buttons.set(theme.id, button);
    });

    function show() {
      const { light, dark } = colours(current);
      buttons.forEach((button, id) => button.setAttribute('aria-pressed', String(id === current.id)));
      name.textContent = current.id === 'custom' ? 'Your colours' : find(current.id).name;
      preview.style.setProperty('--l', light);
      preview.style.setProperty('--d', dark);
      lightInput.value = light;
      darkInput.value = dark;
      note.textContent = contrast(light, dark) < 1.35
        ? 'Those two colours are very close, so the squares may be hard to tell apart.'
        : '';
    }

    function choose(choice) {
      current = choice;
      apply(current);
      save(current);
      show();
    }

    function custom() {
      choose({ id: 'custom', light: lightInput.value, dark: darkInput.value });
    }

    lightInput.addEventListener('input', custom);
    darkInput.addEventListener('input', custom);

    // The colour pickers start from the colours on the board, so a tweak is a small step.
    show();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
