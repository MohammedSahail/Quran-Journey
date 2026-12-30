/* Quran Journey — reviewed Quran reader
 * IMPORTANT: AlQuran Cloud supports /juz/{number}/{edition}; unlike Surah,
 * Juz does NOT expose the multi-edition /editions/{a,b} route. We request
 * each Juz edition separately. Text is never fabricated or silently replaced.
 */
(() => {
  'use strict';
  const API_BASES = [
    'https://api.alquran.cloud/v1',
    'https://alquran.api.islamic.network/v1'
  ];
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const names = [
    'Al-Fatihah','Al-Baqarah',"Ali 'Imran",'An-Nisa',"Al-Ma'idah",'Al-Anam',"Al-A'raf",'Al-Anfal','At-Tawbah','Yunus','Hud','Yusuf',"Ar-Ra'd",'Ibrahim','Al-Hijr','An-Nahl','Al-Isra','Al-Kahf','Maryam','Ta-Ha','Al-Anbiya','Al-Hajj',"Al-Mu'minun",'An-Nur','Al-Furqan',"Ash-Shu'ara",'An-Naml','Al-Qasas',"Al-Ankabut",'Ar-Rum','Luqman','As-Sajdah','Al-Ahzab','Saba','Fatir','Ya-Sin','As-Saffat','Sad','Az-Zumar','Ghafir','Fussilat','Ash-Shura','Az-Zukhruf','Ad-Dukhan','Al-Jathiyah','Al-Ahqaf','Muhammad','Al-Fath','Al-Hujurat','Qaf','Adh-Dhariyat','At-Tur','An-Najm','Al-Qamar','Ar-Rahman',"Al-Waqi'ah",'Al-Hadid','Al-Mujadilah','Al-Hashr','Al-Mumtahanah','As-Saff','Al-Jumuah','Al-Munafiqun','At-Taghabun','At-Talaq','At-Tahrim','Al-Mulk','Al-Qalam','Al-Haqqah','Al-Maarij','Nuh','Al-Jinn','Al-Muzzammil','Al-Muddaththir','Al-Qiyamah','Al-Insan','Al-Mursalat','An-Naba','An-Naziat','Abasa','At-Takwir','Al-Infitar','Al-Mutaffifin','Al-Inshiqaq','Al-Buruj','At-Tariq',"Al-A'la",'Al-Ghashiyah','Al-Fajr','Al-Balad','Ash-Shams','Al-Layl','Ad-Duha','Ash-Sharh','At-Tin','Al-Alaq','Al-Qadr','Al-Bayyinah','Az-Zalzalah','Al-Adiyat',"Al-Qari'ah",'At-Takathur','Al-Asr','Al-Humazah','Al-Fil','Quraysh',"Al-Ma'un",'Al-Kawthar','Al-Kafirun','An-Nasr','Al-Masad','Al-Ikhlas','Al-Falaq','An-Nas'
  ];
  const TRANSLIT_ID = 'en.transliteration';
  const CACHE_PREFIX = 'qj.quran.cache.v2.';
  const CACHE_INDEX = 'qj.quran.cache.index.v2';
  const MAX_CACHED_SECTIONS = 5;
  let currentMode = 'surah', currentNumber = 1, currentAyahs = [], currentMeta = null;
  let requestToken = 0, transliterationEdition = undefined;
  let autoFrame = 0, autoLastTime = 0;
  const memoryCache = new Map();

  function safeArray(key) { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
  function readState() { try { return JSON.parse(localStorage.getItem('quranJourney.v1') || '{}') || {}; } catch { return {}; } }
  function getFavorites() { const state = readState(); return Array.isArray(state.favorites) ? state.favorites : safeArray('quranJourney.favouriteSurahs'); }
  function saveFavorites(list) {
    const state = readState(); state.favorites = list;
    localStorage.setItem('quranJourney.v1', JSON.stringify(state));
    localStorage.setItem('quranJourney.favouriteSurahs', JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('quran-favorites-updated', { detail: list }));
  }
  const isFavorite = n => getFavorites().map(Number).includes(Number(n));

  function populateSelectors() {
    const surah = $('quranSurah'), juz = $('quranJuz');
    if (surah) surah.innerHTML = names.map((n,i) => `<option value="${i+1}">${String(i+1).padStart(3,'0')} · ${esc(n)}</option>`).join('');
    if (juz) juz.innerHTML = Array.from({length:30},(_,i) => `<option value="${i+1}">Para ${i+1} / Juz ${i+1}</option>`).join('');
  }

  async function requestJsonFrom(base, path, timeoutMs = 14000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${base}${path}`, { headers: { Accept: 'application/json' }, signal: controller.signal, cache: 'no-store' });
      let payload;
      try { payload = await response.json(); } catch { throw new Error(`The Quran provider returned an unreadable response (HTTP ${response.status}).`); }
      if (!response.ok || (payload.code && payload.code !== 200)) {
        const err = new Error(payload.status || `The Quran provider could not find this resource (HTTP ${response.status}).`);
        err.status = response.status || payload.code;
        throw err;
      }
      if (!payload.data) throw new Error('The Quran provider returned an empty response.');
      return { data: payload.data, base };
    } finally { clearTimeout(timer); }
  }

  async function getJson(path) {
    const errors = [];
    for (const base of API_BASES) {
      try { return (await requestJsonFrom(base, path)).data; }
      catch (error) { errors.push(error); }
    }
    const last = errors[errors.length - 1] || new Error('The Quran service is unavailable.');
    if (errors.some(e => e.name === 'AbortError')) throw new Error('The Quran service took too long to respond. Check your connection and tap Load again.');
    if (errors.every(e => e.status === 404)) throw new Error('The Quran provider could not find this edition or section (404). The reader tried both official API hosts. Please choose another translation or try again later.');
    throw new Error(`Unable to load Quran text from either provider. ${last.message || 'Check your internet connection and try again.'}`);
  }

  function sectionPath(mode, number, edition) {
    // Official API: /surah/{number}/{edition} and /juz/{number}/{edition}.
    // Do not use /juz/{number}/editions/{edition1},{edition2}; that route is invalid.
    return mode === 'juz' ? `/juz/${number}/${encodeURIComponent(edition)}` : `/surah/${number}/${encodeURIComponent(edition)}`;
  }
  function editionMap(data) { return new Map((data.ayahs || []).map(a => [Number(a.number), a.text])); }
  function cacheKey(mode, number, translation) { return `${mode}.${number}.${translation}`; }
  function readCachedSection(key) { try { const value = localStorage.getItem(CACHE_PREFIX + key); return value ? JSON.parse(value) : null; } catch { return null; } }
  function writeCachedSection(key, value) {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
      let index = []; try { index = JSON.parse(localStorage.getItem(CACHE_INDEX) || '[]'); } catch {}
      index = [key, ...index.filter(k => k !== key)].slice(0, MAX_CACHED_SECTIONS);
      const old = []; try { old.push(...JSON.parse(localStorage.getItem(CACHE_INDEX) || '[]')); } catch {}
      for (const k of old) if (!index.includes(k)) localStorage.removeItem(CACHE_PREFIX + k);
      localStorage.setItem(CACHE_INDEX, JSON.stringify(index));
    } catch { /* Browser storage may be full or disabled; in-memory reading still works. */ }
  }
  async function loadEdition(mode, number, edition) { return getJson(sectionPath(mode, number, edition)); }

  async function discoverTransliteration() {
    if (transliterationEdition !== undefined) return transliterationEdition;
    transliterationEdition = false;
    try {
      const editions = await getJson('/edition?format=text&language=en');
      const found = (editions || []).find(e => e.identifier === TRANSLIT_ID || (e.type === 'transliteration' && e.language === 'en'));
      if (found?.identifier) transliterationEdition = found.identifier;
    } catch { /* use the known identifier only after a small availability probe */ }
    if (!transliterationEdition) {
      try { const probe = await loadEdition('surah', 1, TRANSLIT_ID); if (probe?.ayahs?.length) transliterationEdition = TRANSLIT_ID; }
      catch { transliterationEdition = false; }
    }
    return transliterationEdition;
  }

  function updateFavoriteUI() {
    const toggle = $('readerFavoriteToggle');
    if (toggle) {
      const show = currentMode === 'surah'; toggle.hidden = !show;
      if (show) { const yes = isFavorite(currentNumber); toggle.textContent = yes ? '♥ Favourite' : '♡ Add favourite'; toggle.classList.toggle('is-favorite', yes); toggle.setAttribute('aria-pressed', String(yes)); }
    }
    const chips = $('readerFavoriteChips'); if (!chips) return;
    const favs = getFavorites().map(Number).filter(n => n >= 1 && n <= 114);
    chips.innerHTML = favs.length ? favs.map(n => `<button class="favorite-chip" type="button" data-reader-fav="${n}">${n}. ${esc(names[n-1])}</button>`).join('') : '<span class="favorite-empty">No favourites yet — tap the heart on a Surah.</span>';
    chips.querySelectorAll('[data-reader-fav]').forEach(b => b.addEventListener('click', () => window.openQuranSurah(Number(b.dataset.readerFav))));
  }
  function toggleFavorite(n) {
    const set = new Set(getFavorites().map(Number));
    if (set.has(Number(n))) set.delete(Number(n)); else set.add(Number(n));
    saveFavorites([...set].sort((a,b) => a-b)); updateFavoriteUI();
    if (typeof window.renderSurahFavorites === 'function') window.renderSurahFavorites();
  }

  async function loadAllJuzBoundaries() {
    const jobs = Array.from({length:30}, (_,i) => i+1); let cursor = 0;
    async function worker() {
      while (cursor < jobs.length) {
        const n = jobs[cursor++], node = $(`juzBoundary${n}`); if (!node) continue;
        const key = `quranJourney.juzBoundary.${n}`;
        const cached = localStorage.getItem(key); if (cached) node.textContent = cached;
        try {
          const data = await loadEdition('juz', n, 'quran-uthmani'); const verses = data.ayahs || [];
          if (!verses.length) throw new Error('No Ayahs returned');
          const first = verses[0], last = verses[verses.length-1];
          const label = `${first.surah?.englishName || names[(first.surah?.number || 1)-1]} ${first.numberInSurah} → ${last.surah?.englishName || names[(last.surah?.number || 1)-1]} ${last.numberInSurah} · ${verses.length} Ayahs`;
          node.textContent = label; localStorage.setItem(key, label);
        } catch { if (!cached) node.textContent = 'Tap Read this Para to load its complete verified Ayah sequence.'; }
      }
    }
    await Promise.all(Array.from({length:3}, worker));
  }
  window.loadJuzBoundaries = loadAllJuzBoundaries;

  function stopAutoScroll(message = 'Paused') {
    if (autoFrame) cancelAnimationFrame(autoFrame); autoFrame = 0; autoLastTime = 0;
    const b = $('autoScrollToggle'); if (b) { b.textContent = '▶ Start'; b.setAttribute('aria-pressed','false'); }
    const status = $('autoScrollStatus'); if (status) status.textContent = message;
  }
  function autoScrollTick(time) {
    if (!autoLastTime) autoLastTime = time;
    const delta = Math.min(50, time - autoLastTime); autoLastTime = time;
    const speed = Number($('autoScrollSpeed')?.value || 1);
    window.scrollBy(0, delta * 0.018 * speed);
    const verses = $('quranVerses');
    const readerPage = $('page-reader');
    const end = verses?.getBoundingClientRect().bottom ?? 0;
    const readerActive = readerPage?.classList.contains('active');
    if (!readerActive || !verses || end <= window.innerHeight * 0.55) { stopAutoScroll('Reached the end of this reading'); return; }
    autoFrame = requestAnimationFrame(autoScrollTick);
  }
  function startAutoScroll() {
    if (autoFrame) return;
    if (!$('quranVerses')?.children.length) { const s = $('autoScrollStatus'); if (s) s.textContent = 'Load a Surah or Para first'; return; }
    const b = $('autoScrollToggle'); if (b) { b.textContent = 'Ⅱ Pause'; b.setAttribute('aria-pressed','true'); }
    const status = $('autoScrollStatus'); if (status) status.textContent = `Scrolling at ${$('autoScrollSpeed')?.value || 1}x`;
    autoLastTime = 0; autoFrame = requestAnimationFrame(autoScrollTick);
  }

  async function loadSelection(mode, number) {
    if (!['surah','juz'].includes(mode)) return;
    const max = mode === 'surah' ? 114 : 30;
    if (!Number.isInteger(number) || number < 1 || number > max) return;
    const token = ++requestToken; currentMode = mode; currentNumber = number; stopAutoScroll('Paused');
    $('quranLoading').hidden = false; $('quranLoading').textContent = `Loading complete ${mode === 'juz' ? 'Para' : 'Surah'} ${number}…`;
    $('quranError').hidden = true; $('quranVerses').innerHTML = '';
    $('readerTitle').textContent = mode === 'surah' ? `Surah ${names[number-1]}` : `Para ${number} / Juz ${number}`;
    $('readerSubtitle').textContent = 'Loading Arabic, Roman transliteration and translation…';
    const translationEdition = $('translationEdition')?.value || 'en.sahih';
    const key = cacheKey(mode, number, translationEdition);
    let result = memoryCache.get(key) || readCachedSection(key);
    try {
      if (!result) {
        // The two Juz editions are fetched separately. This is the fix for the 404.
        const [arabic, translation] = await Promise.all([
          loadEdition(mode, number, 'quran-uthmani'),
          loadEdition(mode, number, translationEdition)
        ]);
        if (!arabic.ayahs?.length || !translation.ayahs?.length) throw new Error('The selected section did not return its full Arabic text and translation.');
        const translationByGlobal = editionMap(translation);
        const ayahs = arabic.ayahs.map(a => ({ ...a, translation: translationByGlobal.get(Number(a.number)) || '' }));
        if (ayahs.some(a => !a.translation)) throw new Error('The translation edition returned an incomplete Ayah range. Please choose another translation.');
        result = { meta: arabic.surah || arabic.ayahs[0]?.surah || arabic, ayahs };
        memoryCache.set(key, result); writeCachedSection(key, result);
      }
      if (token !== requestToken) return;
      currentMeta = result.meta; currentAyahs = result.ayahs;
      $('quranLoading').textContent = 'Loading English transliteration…';
      const translitEdition = await discoverTransliteration();
      if (token !== requestToken) return;
      if (translitEdition) {
        try {
          const translitData = await loadEdition(mode, number, translitEdition);
          const romanByGlobal = editionMap(translitData);
          currentAyahs = currentAyahs.map(a => ({ ...a, roman: romanByGlobal.get(Number(a.number)) || '' }));
        } catch { currentAyahs = currentAyahs.map(a => ({ ...a, roman: '' })); }
      } else currentAyahs = currentAyahs.map(a => ({ ...a, roman: '' }));
      if (token !== requestToken) return;
      $('quranLoading').hidden = true;
      const first = currentAyahs[0], last = currentAyahs[currentAyahs.length-1];
      if (mode === 'surah') {
        const meta = result.meta || {};
        $('readerTitle').textContent = `${meta.name || ''} · ${meta.englishName || names[number-1]}`;
        $('readerSubtitle').textContent = `${meta.englishNameTranslation || ''} · ${currentAyahs.length} Ayahs · ${meta.revelationType || ''}`;
      } else {
        $('readerTitle').textContent = `Para ${number} / Juz ${number}`;
        $('readerSubtitle').textContent = `Complete Para · ${currentAyahs.length} Ayahs · ${first.surah?.englishName || 'Surah'} ${first.numberInSurah} to ${last.surah?.englishName || 'Surah'} ${last.numberInSurah}`;
        const boundary = $(`juzBoundary${number}`);
        if (boundary) {
          const label = `${first.surah?.englishName || 'Surah'} ${first.numberInSurah} → ${last.surah?.englishName || 'Surah'} ${last.numberInSurah} · ${currentAyahs.length} Ayahs`;
          boundary.textContent = label; localStorage.setItem(`quranJourney.juzBoundary.${number}`, label);
        }
        window.dispatchEvent(new CustomEvent('quran-opened-juz', { detail: { juz: number } }));
      }
      updateFavoriteUI(); renderAyahs();
      $('prevQuran').disabled = number <= 1; $('nextQuran').disabled = number >= max;
      localStorage.setItem('quranJourney.lastReaderPosition', JSON.stringify({mode, number, ayah: currentAyahs[0]?.number || null}));
    } catch (error) {
      if (token !== requestToken) return;
      $('quranLoading').hidden = true; $('quranError').hidden = false;
      $('quranError').textContent = error.message || 'Unable to load Quran text. Please try again.';
    }
  }

  function renderAyahs() {
    const arabicOn = $('showArabic').checked, romanOn = $('showRoman').checked;
    const translationOn = $('showTranslation').checked, numbersOn = $('showVerseNumbers').checked;
    const romanAvailable = currentAyahs.some(a => a.roman);
    $('quranVerses').innerHTML = currentAyahs.map(a => {
      const surahNumber = a.surah?.number || currentMeta?.number || '';
      const ref = `${surahNumber}:${a.numberInSurah}`;
      const roman = romanOn ? (a.roman ? `<p class="ayah-roman" lang="en">${esc(a.roman)}</p>` : '<p class="ayah-unavailable">English transliteration is not available from the selected provider. Arabic and translation are still available.</p>') : '';
      return `<article class="ayah-card" id="ayah-${a.number}"><div class="ayah-card-top"><span class="ayah-ref">${esc(ref)}</span><div class="ayah-actions"><button class="ayah-read" type="button" data-readayah="${esc(ref)}">✓ Mark read</button><button class="ayah-bookmark" type="button" data-bookmark="${esc(ref)}" aria-label="Bookmark ${esc(ref)}">☆ Save</button></div></div>${arabicOn ? `<p class="ayah-arabic" lang="ar" dir="rtl">${esc(a.text)} ${numbersOn ? `<span class="ayah-number">۞ ${a.numberInSurah}</span>` : ''}</p>` : ''}${roman}${translationOn ? `<p class="ayah-translation" lang="en">${esc(a.translation)}</p>` : ''}</article>`;
    }).join('');
    const completed = safeArray('quranJourney.completedAyahs'), saved = safeArray('quranJourney.ayahBookmarks');
    document.querySelectorAll('[data-readayah]').forEach(btn => {
      const yes = completed.includes(btn.dataset.readayah); btn.classList.toggle('read', yes); btn.textContent = yes ? '✓ Read' : '✓ Mark read';
      btn.addEventListener('click', () => {
        const list = safeArray('quranJourney.completedAyahs'), i = list.indexOf(btn.dataset.readayah);
        if (i >= 0) list.splice(i,1); else list.push(btn.dataset.readayah);
        localStorage.setItem('quranJourney.completedAyahs', JSON.stringify(list));
        btn.classList.toggle('read', i < 0); btn.textContent = i < 0 ? '✓ Read' : '✓ Mark read';
      });
    });
    document.querySelectorAll('[data-bookmark]').forEach(btn => {
      const yes = saved.includes(btn.dataset.bookmark); btn.classList.toggle('saved', yes); btn.textContent = yes ? '★ Saved' : '☆ Save';
      btn.addEventListener('click', () => {
        const list = safeArray('quranJourney.ayahBookmarks'), i = list.indexOf(btn.dataset.bookmark);
        if (i >= 0) list.splice(i,1); else list.push(btn.dataset.bookmark);
        localStorage.setItem('quranJourney.ayahBookmarks', JSON.stringify(list));
        btn.classList.toggle('saved', i < 0); btn.textContent = i < 0 ? '★ Saved' : '☆ Save';
      });
    });
    const status = $('romanSourceStatus');
    if (status) status.textContent = romanAvailable ? 'Verified English transliteration loaded.' : 'English transliteration is unavailable from the provider right now; it has not been guessed.';
  }

  $('quranMode').addEventListener('change', e => {
    const isJuz = e.target.value === 'juz'; $('surahPickerWrap').hidden = isJuz; $('juzPickerWrap').hidden = !isJuz;
  });
  $('loadQuran').addEventListener('click', () => {
    const mode = $('quranMode').value, number = Number(mode === 'surah' ? $('quranSurah').value : $('quranJuz').value);
    loadSelection(mode, number);
  });
  ['showArabic','showRoman','showTranslation','showVerseNumbers'].forEach(id => $(id).addEventListener('change', renderAyahs));
  $('translationEdition')?.addEventListener('change', () => { if (currentAyahs.length) loadSelection(currentMode, currentNumber); });
  $('prevQuran').addEventListener('click', () => loadSelection(currentMode, Math.max(1,currentNumber-1)));
  $('nextQuran').addEventListener('click', () => loadSelection(currentMode, Math.min(currentMode === 'surah' ? 114 : 30,currentNumber+1)));
  window.openQuranSurah = n => { $('quranMode').value='surah'; $('surahPickerWrap').hidden=false; $('juzPickerWrap').hidden=true; $('quranSurah').value=String(n); if (window.go) window.go('reader'); loadSelection('surah',Number(n)); };
  window.openQuranJuz = n => { $('quranMode').value='juz'; $('surahPickerWrap').hidden=true; $('juzPickerWrap').hidden=false; $('quranJuz').value=String(n); if (window.go) window.go('reader'); loadSelection('juz',Number(n)); };
  $('readerFavoriteToggle')?.addEventListener('click', () => { if (currentMode === 'surah') toggleFavorite(currentNumber); });
  $('autoScrollToggle')?.addEventListener('click', () => { if (autoFrame) stopAutoScroll(); else startAutoScroll(); });
  $('autoScrollSpeed')?.addEventListener('change', () => { if (autoFrame) $('autoScrollStatus').textContent = `Scrolling at ${$('autoScrollSpeed').value}x`; });
  $('autoScrollTop')?.addEventListener('click', () => { stopAutoScroll('Paused'); $('readerTitle')?.scrollIntoView({behavior:'smooth',block:'start'}); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopAutoScroll('Paused while tab is hidden'); });
  window.addEventListener('beforeunload', () => stopAutoScroll());
  window.addEventListener('quran-favorites-updated', updateFavoriteUI);
  populateSelectors(); updateFavoriteUI(); loadSelection('surah',1);
})();
