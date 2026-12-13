/* =========================================
   MI BIBLIOTECA - SCRIPT COMPLETO
========================================= */

const $ = id => document.getElementById(id);

const STORE = 'miBiblioteca_v1';
const USER_STORE = 'miBiblioteca_user';

const uid = () => Math.random().toString(36).slice(2, 10);

function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

let books = readStorage(STORE, []);
let user = readStorage(USER_STORE, null);

if (!Array.isArray(books)) books = [];

books = books.map(book => ({
  ...book,
  id: String(book.id || uid()),
  chapters: Array.isArray(book.chapters) ? book.chapters : [],
  ratings: Array.isArray(book.ratings) ? book.ratings : [],
  shareCode: book.shareCode || ''
}));

let currentBookId = null;
let currentChapter = 0;
let coverData = '';

let readerBookId = null;
let readerChapter = 0;
let readerPage = 0;

let ratingValue = 0;
let sharedReaderBook = null;
let isSharedReader = false;

let audioChunks = [];
let audioIndex = 0;
let audioMode = 'editor';
let audioPreparedText = '';
let audioPlaying = false;

const saveAll = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify(books));
  } catch (error) {
    toast('No hay suficiente espacio para guardar. Prueba con una portada más pequeña.');
  }
};

/* =========================================
   FUNCIONES GENERALES
========================================= */

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function toast(message) {
  const element = $('toast');
  if (!element) return;

  element.textContent = message;
  element.classList.add('show');

  setTimeout(() => element.classList.remove('show'), 2600);
}

function bookById(id) {
  return books.find(book => book.id === id);
}

function ensureBookCodes() {
  // Los códigos personalizados se crean manualmente.
}

/* =========================================
   BUSCAR LIBRO POR CÓDIGO PERSONALIZADO
========================================= */

function findBookByCode(value) {
  const code = String(value || '').trim().toUpperCase();

  return books.find(book =>
    String(book.shareCode || '').trim().toUpperCase() === code
  ) || null;
}

/* =========================================
   CÓDIGOS PORTÁTILES ANTERIORES
========================================= */

function encodeBookForSharing(book) {
  const payload = {
    version: 2,
    title: book.title || '',
    author: book.author || '',
    genre: book.genre || '',
    description: book.description || '',
    cover: book.cover || '',
    chapters: (book.chapters || []).map(chapter => ({
      title: chapter.title || '',
      text: chapter.text || ''
    }))
  };

  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  return 'BIB2-' + btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function decodeSharedBook(code) {
  try {
    const raw = code.trim()
      .replace(/^BIB2-/i, '')
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    const binary = atob(raw);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes));

    if (
      data.version !== 2 ||
      !data.title ||
      !Array.isArray(data.chapters)
    ) {
      return null;
    }

    return {
      ...data,
      id: 'shared-' + uid(),
      chapters: data.chapters.map(chapter => ({
        title: chapter.title || '',
        text: chapter.text || ''
      })),
      ratings: [],
      shareCode: '',
      created: new Date().toISOString()
    };
  } catch (error) {
    return null;
  }
}

/* =========================================
   INGRESAR CÓDIGO PARA LEER Y ESCUCHAR
========================================= */

function accessBookByCode() {
  const input = $('accessBookCode');
  const message = $('accessCodeMessage');

  if (!input || !message) return;

  const code = input.value.trim().toUpperCase();

  if (!code) {
    message.textContent = 'Escribe el código del libro.';
    message.classList.add('error');
    return;
  }

  let book = null;

  // Compatibilidad con los códigos BIB2 anteriores.
  if (/^BIB2-/i.test(code)) {
    book = decodeSharedBook(code);
  } else {
    book = findBookByCode(code);
  }

  if (!book) {
    message.textContent = 'No encontramos ningún libro con ese código.';
    message.classList.add('error');
    return;
  }

  message.textContent = '¡Código correcto! Abriendo tu libro...';
  message.classList.remove('error');

  input.value = '';

  if (/^BIB2-/i.test(code)) {
    sharedReaderBook = book;
    isSharedReader = true;
    document.body.classList.add('reader-guest');
  } else {
    sharedReaderBook = null;
    isSharedReader = false;
    document.body.classList.remove('reader-guest');
  }

  openReader(book.id, 0);
}

/* =========================================
   NAVEGACIÓN Y PREFERENCIAS
========================================= */

function showView(name) {
  if (
    name !== 'chapters' &&
    name !== 'reader' &&
    'speechSynthesis' in window &&
    speechSynthesis.speaking
  ) {
    stopAudioPlayback();
  }

  document.querySelectorAll('.view').forEach(view => {
    view.classList.add('hidden');
  });

  const target = $(name + 'View');
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-link').forEach(button => {
    button.classList.toggle('active', button.dataset.view === name);
  });

  window.scrollTo(0, 0);

  if (name === 'books') renderBooks();
  if (name === 'home') renderHome();
}

function setTheme(theme) {
  document.body.classList.remove(
    'theme-rose',
    'theme-night',
    'theme-sage',
    'theme-white',
    'theme-purple'
  );

  if (theme && theme !== 'lavender') {
    document.body.classList.add('theme-' + theme);
  }

  localStorage.setItem('miBiblioteca_theme', theme || 'lavender');

  if ($('readerTheme')) {
    $('readerTheme').value = theme || 'white';
  }
}

function applyUser() {
  if (!user) return;

  $('welcome').classList.add('hidden');
  $('app').classList.remove('hidden');

  $('sideName').textContent = user.name;
  $('topGreeting').textContent = 'Hola, ' + user.name + ' ✦';

  setTheme(user.color || 'lavender');
  renderHome();
}

/* =========================================
   PORTADAS Y TARJETAS
========================================= */

function coverMarkup(book, cls = 'book-cover') {
  return `<div class="${cls}">
    ${
      book.cover
        ? `<img src="${book.cover}" alt="Portada de ${escapeHTML(book.title)}">`
        : `<div class="cover-placeholder">${escapeHTML(book.title)}</div>
           <span class="cover-author">${escapeHTML(book.author)}</span>`
    }
  </div>`;
}

function cardMarkup(book) {
  return `<div class="book-card" data-open="${escapeHTML(book.id)}">
    ${coverMarkup(book)}
    <h4>${escapeHTML(book.title)}</h4>
    <p>${escapeHTML(book.author)} · ${book.chapters.length} capítulo(s)</p>
  </div>`;
}

function renderHome() {
  if (!$('recentBooks')) return;

  $('recentBooks').innerHTML = books.slice(0, 4).map(cardMarkup).join('');

  $('homeEmpty').classList.toggle('hidden', books.length > 0);
  $('recentBooks').classList.toggle('hidden', books.length === 0);

  bindBookCards();
}

function renderBooks() {
  if (!$('searchBooks')) return;

  const query = ($('searchBooks').value || '').toLowerCase();

  const list = books.filter(book =>
    ((book.title || '') + ' ' + (book.author || '')).toLowerCase().includes(query)
  );

  $('allBooks').innerHTML = list.map(cardMarkup).join('');

  $('booksEmpty').classList.toggle('hidden', list.length > 0);
  $('allBooks').classList.toggle('hidden', list.length === 0);

  bindBookCards();
}

function bindBookCards() {
  document.querySelectorAll('[data-open]').forEach(element => {
    element.onclick = () => openDetail(element.dataset.open);
  });
}

/* =========================================
   EVENTOS DE NAVEGACIÓN
========================================= */

document.querySelectorAll('[data-view]').forEach(element => {
  element.addEventListener('click', () => {
    const view = element.dataset.view;

    if (view === 'create') resetBookForm();

    showView(view);
  });
});

$('enterLibrary').onclick = () => {
  const name = $('readerName').value.trim();

  if (!name) {
    toast('Escribe tu nombre para continuar.');
    return;
  }

  user = {
    name,
    color: $('favoriteColor').value,
    genre: $('favoriteGenre').value
  };

  localStorage.setItem(USER_STORE, JSON.stringify(user));
  applyUser();
};

$('changeProfile').onclick = () => {
  $('readerName').value = user?.name || '';
  $('favoriteColor').value = user?.color || 'lavender';
  $('favoriteGenre').value = user?.genre || 'Romance';

  $('welcome').classList.remove('hidden');
  $('app').classList.add('hidden');
};

/* =========================================
   CREAR Y EDITAR LIBROS
========================================= */

function resetBookForm() {
  currentBookId = null;
  coverData = '';

  $('bookForm').reset();

  $('coverPreview').innerHTML =
    '<span class="upload-symbol">＋</span><strong>Agregar portada</strong><small>JPG, PNG o WEBP</small>';

  $('editorHeading').textContent = 'Crear un libro';
}

$('coverInput').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    toast('Selecciona un archivo de imagen.');
    return;
  }

  const url = URL.createObjectURL(file);
  const image = new Image();

  image.onload = () => {
    const maxW = 520;
    const maxH = 760;
    const scale = Math.min(1, maxW / image.width, maxH / image.height);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);

    canvas.getContext('2d').drawImage(
      image, 0, 0, canvas.width, canvas.height
    );

    coverData = canvas.toDataURL('image/jpeg', 0.72);

    $('coverPreview').innerHTML =
      `<img src="${coverData}" alt="Vista previa de portada">`;

    URL.revokeObjectURL(url);
  };

  image.onerror = () => {
    URL.revokeObjectURL(url);
    toast('No se pudo cargar la portada. Prueba con JPG o PNG.');
  };

  image.src = url;
};

$('bookForm').onsubmit = event => {
  event.preventDefault();

  const oldBook = currentBookId ? bookById(currentBookId) : null;

  const book = {
    id: currentBookId || uid(),
    title: $('bookTitle').value.trim(),
    author: $('bookAuthor').value.trim(),
    genre: $('bookGenre').value,
    description: $('bookDescription').value.trim(),
    cover: coverData || oldBook?.cover || '',
    chapters: oldBook?.chapters || [],
    ratings: oldBook?.ratings || [],
    shareCode: oldBook?.shareCode || '',
    created: oldBook?.created || new Date().toISOString()
  };

  if (!currentBookId) {
    books.unshift(book);
  } else {
    const index = books.findIndex(item => item.id === currentBookId);
    if (index !== -1) books[index] = book;
  }

  currentBookId = book.id;

  saveAll();
  openChapters(book.id);

  toast('Libro guardado. ¡A escribir!');
};

function editBookDetails(id) {
  const book = bookById(id);
  if (!book) return;

  currentBookId = id;
  coverData = book.cover || '';

  $('editorHeading').textContent = 'Editar libro';
  $('bookTitle').value = book.title || '';
  $('bookAuthor').value = book.author || '';
  $('bookGenre').value = book.genre || 'Romance';
  $('bookDescription').value = book.description || '';

  $('coverPreview').innerHTML = book.cover
    ? `<img src="${book.cover}" alt="Portada">`
    : '<span class="upload-symbol">＋</span><strong>Agregar portada</strong><small>JPG, PNG o WEBP</small>';

  showView('create');
};

/* =========================================
   EDITOR DE CAPÍTULOS
========================================= */

function openChapters(id) {
  currentBookId = id;

  const book = bookById(id);
  if (!book) return;

  if (!book.chapters.length) {
    book.chapters.push({ title: '', text: '' });
  }

  currentChapter = 0;

  renderChapterEditor();
  showView('chapters');
}

function renderChapterEditor() {
  const book = bookById(currentBookId);
  if (!book) return;

  audioPreparedText = '';
  $('audioControls').classList.add('hidden');

  $('audioStatus').textContent =
    'Primero termina de escribir y guarda tu capítulo para preparar la narración.';

  $('chapterBookTitle').textContent = book.title;

  $('chapterList').innerHTML = book.chapters.map((chapter, index) => `
    <button class="chapter-item ${index === currentChapter ? 'active' : ''}" data-ch="${index}">
      Capítulo ${index + 1}
      <small>${escapeHTML(chapter.title || 'Sin subtítulo')}</small>
    </button>
  `).join('');

  bindChapterButtons();

  const chapter = book.chapters[currentChapter] || { title: '', text: '' };

  $('chapterNumber').textContent = 'CAPÍTULO ' + (currentChapter + 1);
  $('chapterTitle').value = chapter.title || '';
  $('chapterText').value = chapter.text || '';

  updateWords();
}

function bindChapterButtons() {
  document.querySelectorAll('[data-ch]').forEach(button => {
    button.onclick = () => {
      saveCurrentChapter(false);
      currentChapter = Number(button.dataset.ch);
      renderChapterEditor();
    };
  });
}

function renderChapterListOnly() {
  const book = bookById(currentBookId);
  if (!book) return;

  $('chapterList').innerHTML = book.chapters.map((chapter, index) => `
    <button class="chapter-item ${index === currentChapter ? 'active' : ''}" data-ch="${index}">
      Capítulo ${index + 1}
      <small>${escapeHTML(chapter.title || 'Sin subtítulo')}</small>
    </button>
  `).join('');

  bindChapterButtons();
}

function saveCurrentChapter(notify = true) {
  const book = bookById(currentBookId);
  if (!book) return;

  let chapter = book.chapters[currentChapter];

  if (!chapter) {
    chapter = { title: '', text: '' };
    book.chapters[currentChapter] = chapter;
  }

  chapter.title = $('chapterTitle').value.trim();
  chapter.text = $('chapterText').value;

  saveAll();
  renderChapterListOnly();

  if (notify) toast('Capítulo guardado correctamente.');
}

$('chapterTitle').oninput = () => {
  audioPreparedText = '';
  $('audioControls').classList.add('hidden');

  $('audioStatus').textContent =
    'El capítulo cambió. Guarda y prepara nuevamente el audio.';

  renderChapterListOnly();
};

$('chapterText').oninput = () => {
  audioPreparedText = '';
  $('audioControls').classList.add('hidden');

  $('audioStatus').textContent =
    'El capítulo cambió. Guarda y prepara nuevamente el audio.';

  updateWords();
};

function updateWords() {
  const words = ($('chapterText').value.trim().match(/\S+/g) || []).length;
  $('wordCount').textContent = words + ' palabras';
}

$('saveChapter').onclick = () => saveCurrentChapter(true);

$('addChapter').onclick = () => {
  stopAudioPlayback('Audio detenido al crear otro capítulo.');

  saveCurrentChapter(false);

  const book = bookById(currentBookId);
  if (!book) return;

  book.chapters.push({ title: '', text: '' });
  currentChapter = book.chapters.length - 1;

  saveAll();
  renderChapterEditor();
};

$('nextChapter').onclick = () => {
  stopAudioPlayback('Audio detenido al cambiar de capítulo.');

  saveCurrentChapter(false);

  const book = bookById(currentBookId);
  if (!book) return;

  if (currentChapter === book.chapters.length - 1) {
    book.chapters.push({ title: '', text: '' });
  }

  currentChapter = Math.min(currentChapter + 1, book.chapters.length - 1);

  saveAll();
  renderChapterEditor();
};

$('deleteChapter').onclick = () => {
  const book = bookById(currentBookId);
  if (!book) return;

  if (!confirm('¿Seguro que deseas eliminar este capítulo?')) return;

  if (book.chapters.length === 1) {
    book.chapters[0] = { title: '', text: '' };
  } else {
    book.chapters.splice(currentChapter, 1);
    currentChapter = Math.max(0, currentChapter - 1);
  }

  saveAll();
  renderChapterEditor();

  toast('Capítulo eliminado.');
};

$('finishBook').onclick = () => {
  saveCurrentChapter(false);
  openDetail(currentBookId);
};

/* =========================================
   AUDIO Y NARRACIÓN
========================================= */

function splitForSpeech(text) {
  const sentences =
    String(text).replace(/\s+/g, ' ').match(/[^.!?;:]+[.!?;:]*/g) || [String(text)];

  const chunks = [];
  let part = '';

  for (const sentence of sentences) {
    const clean = sentence.trim();
    if (!clean) continue;

    if ((part + ' ' + clean).trim().length > 220) {
      if (part) chunks.push(part.trim());
      part = clean;
    } else {
      part = (part + ' ' + clean).trim();
    }
  }

  if (part) chunks.push(part.trim());

  return chunks;
}

function audioStatus(message) {
  const id = audioMode === 'reader' ? 'readerAudioStatus' : 'audioStatus';
  if ($(id)) $(id).textContent = message;
}

function stopAudioPlayback(message = 'Reproducción detenida.') {
  if ('speechSynthesis' in window) {
    speechSynthesis.cancel();
  }

  audioChunks = [];
  audioIndex = 0;
  audioPlaying = false;

  audioStatus(message);
}

function speakNextChunk() {
  if (!audioChunks.length || audioIndex >= audioChunks.length) {
    audioPlaying = false;
    audioStatus('✓ El capítulo terminó. Puedes volver a escucharlo cuando quieras.');
    return;
  }

  const utterance = new SpeechSynthesisUtterance(audioChunks[audioIndex]);

  utterance.lang = 'es-ES';
  utterance.rate = 0.92;
  utterance.pitch = 1;

  const voices = speechSynthesis.getVoices();

  const spanishVoice =
    voices.find(voice =>
      /^es(-|_)/i.test(voice.lang) &&
      /female|mujer|helena|monica|paulina|sabina/i.test(voice.name)
    ) ||
    voices.find(voice => /^es(-|_)/i.test(voice.lang));

  if (spanishVoice) utterance.voice = spanishVoice;

  utterance.onend = () => {
    audioIndex++;

    if (audioPlaying) {
      speakNextChunk();
    }
  };

  utterance.onerror = () => {
    audioPlaying = false;
    audioStatus('No se pudo reproducir el audio. Comprueba el navegador y el sonido.');
  };

  speechSynthesis.speak(utterance);
}

function startAudio(text, mode) {
  if (!('speechSynthesis' in window)) {
    toast('Este navegador no tiene lectura en voz alta. Usa Chrome o Edge actualizado.');
    return;
  }

  speechSynthesis.cancel();

  audioMode = mode;
  audioChunks = splitForSpeech(text);
  audioIndex = 0;

  if (!audioChunks.length) {
    audioPlaying = false;
    audioStatus('Este capítulo todavía no tiene texto para escuchar.');
    return;
  }

  audioPlaying = true;
  audioStatus('♫ Reproduciendo...');

  speakNextChunk();
}

function pauseAudio() {
  if (!('speechSynthesis' in window)) return;

  if (speechSynthesis.speaking) {
    speechSynthesis.pause();
    audioPlaying = false;
    audioStatus('Audio en pausa. Pulsa Continuar para seguir.');
  }
}

function resumeAudio() {
  if (!('speechSynthesis' in window)) return;

  if (!audioChunks.length) {
    audioStatus('Primero prepara el audio del capítulo.');
    return;
  }

  if (speechSynthesis.paused) {
    audioPlaying = true;
    speechSynthesis.resume();
    audioStatus('♫ Continuando la narración...');
  } else if (!speechSynthesis.speaking) {
    audioPlaying = true;
    speakNextChunk();
  }
}

$('prepareAudio').onclick = () => {
  saveCurrentChapter(false);

  const chapter = bookById(currentBookId)?.chapters[currentChapter];

  if (!chapter || !chapter.text.trim()) {
    toast('Escribe el texto del capítulo antes de preparar el audio.');
    return;
  }

  audioMode = 'editor';
  audioPreparedText = (chapter.title ? chapter.title + '. ' : '') + chapter.text;

  $('audioControls').classList.remove('hidden');

  audioStatus('✓ Capítulo guardado. Tu narración está lista.');
  toast('Capítulo guardado y audio preparado.');
};

$('playAudio').onclick = () => {
  if (!audioPreparedText) {
    $('prepareAudio').click();
    if (!audioPreparedText) return;
  }

  startAudio(audioPreparedText, 'editor');
};

$('pauseAudio').onclick = pauseAudio;
$('resumeAudio').onclick = resumeAudio;
$('stopAudio').onclick = () => stopAudioPlayback();

$('readerPlay').onclick = () => {
  const book = readerBook();
  if (!book) return;

  const chapter = book.chapters[readerChapter];
  if (!chapter) return;

  startAudio(
    (chapter.title ? chapter.title + '. ' : '') + (chapter.text || ''),
    'reader'
  );
};

$('readerPause').onclick = pauseAudio;
$('readerResume').onclick = resumeAudio;
$('readerStop').onclick = () => stopAudioPlayback();

/* =========================================
   DETALLE DEL LIBRO
========================================= */

function openDetail(id) {
  const book = bookById(id);
  if (!book) return;

  currentBookId = id;

  const ratings = book.ratings || [];

  const average = ratings.length
    ? (ratings.reduce((total, value) => total + value, 0) / ratings.length).toFixed(1)
    : 'Sin calificar';

  $('bookDetail').innerHTML = `
    <div class="detail-hero">
      ${coverMarkup(book, 'detail-cover')}

      <div class="detail-info">
        <span class="eyebrow">${escapeHTML(book.genre)} · TU LIBRO</span>
        <h2>${escapeHTML(book.title)}</h2>
        <div class="byline">Escrito por ${escapeHTML(book.author)}</div>
        <p class="synopsis">${escapeHTML(book.description)}</p>

        <div class="detail-actions">
          <button class="btn primary" id="detailRead">Leer libro</button>
          <button class="btn outline" id="detailEdit">Editar libro</button>
          <button class="btn outline" id="detailChapters">Editar capítulos</button>
          <button class="btn outline" id="detailDelete">Borrar</button>
          <button class="btn outline" id="detailShare">Crear código</button>
          <button class="btn outline" id="detailDownload">Descargar PDF</button>
          <button class="btn outline" id="detailRate">Calificar ★</button>
        </div>

        <div class="detail-stats">
          ${book.chapters.length} capítulo(s) · Calificación: ${average}
          ${book.shareCode ? `<br>Código guardado: <strong>${escapeHTML(book.shareCode)}</strong>` : ''}
        </div>
      </div>
    </div>

    <div class="chapter-preview">
      <h3>Contenido</h3>

      ${book.chapters.map((chapter, index) => `
        <div class="chapter-row">
          <span>Capítulo ${index + 1}: ${escapeHTML(chapter.title || 'Sin subtítulo')}</span>
          <button data-readchapter="${index}">Leer →</button>
        </div>
      `).join('')}
    </div>
  `;

  showView('detail');

  $('detailRead').onclick = () => openReader(id, 0);
  $('detailEdit').onclick = () => editBookDetails(id);
  $('detailChapters').onclick = () => openChapters(id);
  $('detailShare').onclick = () => openShare(id);
  $('detailDownload').onclick = () => downloadBook(id);
  $('detailRate').onclick = () => openRate(id);
  $('detailDelete').onclick = () => deleteBook(id);

  document.querySelectorAll('[data-readchapter]').forEach(button => {
    button.onclick = () => openReader(id, Number(button.dataset.readchapter));
  });
}

/* =========================================
   CREAR Y GUARDAR CÓDIGO PERSONALIZADO
========================================= */

function openShare(id) {
  const book = bookById(id);
  if (!book) return;

  let modal = document.getElementById('customCodeModal');

  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'customCodeModal';

    modal.style.cssText = `
      position: fixed;
      inset: 0;
      background: rgba(25, 20, 30, 0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 99999;
    `;

    modal.innerHTML = `
      <div style="
        background: white;
        color: #302b34;
        width: 100%;
        max-width: 420px;
        padding: 28px;
        border-radius: 18px;
        box-shadow: 0 15px 50px rgba(0,0,0,.2);
      ">
        <h2 style="margin-top:0;">Crear código del libro</h2>

        <p style="color:#777;">
          Escribe el código personalizado que deseas utilizar para ingresar a este libro.
        </p>

        <label for="customBookCode" style="display:block;margin-bottom:8px;font-weight:bold;">
          Nombre del código
        </label>

        <input
          id="customBookCode"
          type="text"
          maxlength="40"
          placeholder="Ejemplo: STEFFY_12"
          autocomplete="off"
          style="
            width:100%;
            box-sizing:border-box;
            padding:13px;
            border:1px solid #ddd;
            border-radius:10px;
            font-size:16px;
            margin-bottom:12px;
          "
        >

        <p id="customCodeError" style="
          color:#c03952;
          font-size:13px;
          min-height:18px;
        "></p>

        <button id="saveCustomCode" style="
          width:100%;
          padding:13px;
          background:#9875a9;
          color:white;
          border:0;
          border-radius:10px;
          font-size:15px;
          cursor:pointer;
          margin-bottom:10px;
        ">
          Guardar código
        </button>

        <button id="cancelCustomCode" style="
          width:100%;
          padding:12px;
          background:#eee;
          color:#333;
          border:0;
          border-radius:10px;
          cursor:pointer;
        ">
          Cancelar
        </button>

        <p id="savedCustomCode" style="
          display:none;
          margin-top:18px;
          padding:12px;
          background:#f4eff7;
          border-radius:10px;
          word-break:break-word;
        "></p>
      </div>
    `;

    document.body.appendChild(modal);
  }

  modal.style.display = 'flex';

  const input = $('customBookCode');
  const error = $('customCodeError');
  const saved = $('savedCustomCode');

  input.value = book.shareCode || '';
  error.textContent = '';
  saved.style.display = 'none';

  $('saveCustomCode').onclick = () => {
    const code = input.value.trim().toUpperCase();

    if (!code) {
      error.textContent = 'Escribe un código antes de guardar.';
      return;
    }

    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      error.textContent =
        'Usa de 3 a 40 caracteres: letras, números, guion o guion bajo.';
      return;
    }

    const duplicate = books.find(item =>
      item.id !== book.id &&
      String(item.shareCode || '').trim().toUpperCase() === code
    );

    if (duplicate) {
      error.textContent = 'Ese código ya pertenece a otro libro.';
      return;
    }

    book.shareCode = code;

    saveAll();

    error.textContent = '';

    saved.style.display = 'block';
    saved.textContent = '¡Código guardado correctamente! Código: ' + code;

    toast('Tu código personalizado se guardó correctamente.');

    // Actualiza el detalle para mostrar el código guardado.
    openDetail(book.id);

    // Mantiene visible la ventana para confirmar el código.
    modal.style.display = 'flex';
  };

  $('cancelCustomCode').onclick = () => {
    modal.style.display = 'none';
  };
}

/* =========================================
   DESCARGAR LIBRO EN PDF
========================================= */

function downloadBook(id) {
  const book = bookById(id);
  if (!book) return;

  const chapters = (book.chapters || []).map((chapter, index) => `
    <section class="chapter">
      <h2>Capítulo ${index + 1}</h2>
      <h3>${escapeHTML(chapter.title || 'Sin título')}</h3>
      <div class="chapter-text">${escapeHTML(chapter.text || 'Capítulo sin contenido.')}</div>
    </section>
  `).join('');

  const cover = book.cover
    ? `<img class="cover" src="${book.cover}" alt="Portada">`
    : `<div class="cover-placeholder">${escapeHTML(book.title)}</div>`;

  const printWindow = window.open('', '_blank');

  if (!printWindow) {
    toast('Permite las ventanas emergentes para descargar el PDF.');
    return;
  }

  printWindow.document.open();

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${escapeHTML(book.title)}</title>

      <style>
        @page {
          size: A4;
          margin: 2.2cm;
        }

        * {
          box-sizing: border-box;
        }

        body {
          font-family: Georgia, serif;
          color: #302b34;
          line-height: 1.8;
          margin: 0;
        }

        .book-cover-page {
          min-height: 90vh;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          text-align: center;
          page-break-after: always;
        }

        .cover {
          width: 250px;
          max-height: 360px;
          object-fit: contain;
          margin-bottom: 25px;
        }

        .cover-placeholder {
          width: 250px;
          min-height: 320px;
          background: #eee5ef;
          display: grid;
          place-items: center;
          padding: 25px;
          font-size: 27px;
          font-weight: bold;
          margin-bottom: 25px;
        }

        h1 {
          font-size: 32px;
          line-height: 1.3;
          margin: 10px 0;
        }

        .author {
          font-size: 16px;
          color: #776b7c;
        }

        .description {
          max-width: 560px;
          margin: 30px auto;
          text-align: justify;
        }

        .chapter {
          page-break-before: always;
        }

        .chapter h2 {
          text-align: center;
          font-size: 23px;
          margin-top: 30px;
        }

        .chapter h3 {
          text-align: center;
          font-size: 19px;
          margin-bottom: 35px;
        }

        .chapter-text {
          white-space: pre-wrap;
          text-align: justify;
          font-size: 12pt;
          line-height: 2;
        }

        .print-note {
          font-family: Arial, sans-serif;
          text-align: center;
          color: #777;
          font-size: 11px;
          margin-top: 25px;
        }

        @media print {
          .print-note {
            display: none;
          }
        }
      </style>
    </head>

    <body>
      <div class="book-cover-page">
        ${cover}
        <h1>${escapeHTML(book.title)}</h1>
        <p class="author">Escrito por ${escapeHTML(book.author)}</p>
        <div class="description">${escapeHTML(book.description)}</div>
      </div>

      ${chapters}

      <p class="print-note">
        Mi Biblioteca · ${escapeHTML(book.title)}
      </p>

      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 700);
        };
      <\/script>
    </body>
    </html>
  `);

  printWindow.document.close();

  toast('Selecciona "Guardar como PDF" en la ventana de impresión.');
}

/* =========================================
   LECTOR DE LIBROS
========================================= */

function readerBook() {
  return isSharedReader
    ? sharedReaderBook
    : bookById(readerBookId);
}

function bookmarkKey() {
  return 'miBiblioteca_progress_' + readerBookId;
}

function saveReadingProgress(showMessage = true) {
  const book = readerBook();
  if (!book) return;

  try {
    localStorage.setItem(bookmarkKey(), JSON.stringify({
      chapter: readerChapter,
      page: readerPage,
      updated: new Date().toISOString()
    }));
  } catch (error) {
    // Si el navegador no permite guardar el progreso, la lectura continúa.
  }

  if (showMessage) {
    toast('Tu lectura quedó guardada.');
  }
}

function openReader(id, chapterIndex) {
  stopAudioPlayback('Audio listo cuando quieras escuchar.');

  readerBookId = id;

  const book = readerBook();
  if (!book) return;

  let saved = null;

  if (!isSharedReader) {
    saved = readStorage('miBiblioteca_progress_' + id, null);
  }

  readerChapter = chapterIndex;
  readerPage = 0;

  if (chapterIndex === 0 && saved) {
    readerChapter = Math.min(
      saved.chapter || 0,
      Math.max(0, book.chapters.length - 1)
    );

    readerPage = saved.page || 0;
  }

  renderReader();
  showView('reader');
}

function renderReader() {
  const book = readerBook();
  if (!book) return;

  const chapter = book.chapters[readerChapter] || {
    title: '',
    text: ''
  };

  const words = (chapter.text || '').trim().split(/\s+/).filter(Boolean);
  const wordsPerPage = 210;
  const pages = Math.max(1, Math.ceil(words.length / wordsPerPage));

  readerPage = Math.min(readerPage, pages - 1);

  const start = readerPage * wordsPerPage;
  const content = words.slice(start, start + wordsPerPage).join(' ');

  $('readerBookName').textContent = book.title;

  $('readerCover').innerHTML = book.cover
    ? `<img src="${book.cover}" alt="Portada de ${escapeHTML(book.title)}">`
    : `<div>${escapeHTML(book.title)}</div>`;

  $('readerCover').classList.remove('hidden');

  $('readerChapterNo').textContent =
    'CAPÍTULO ' + (readerChapter + 1);

  $('readerChapterTitle').textContent =
    chapter.title || 'Sin título';

  $('readerText').textContent =
    content || 'Este capítulo todavía no contiene texto.';

  $('readerPageCount').textContent = '— ' + (readerPage + 1) + ' —';

  $('readerProgress').textContent =
    `Página ${readerPage + 1} de ${pages} · Capítulo ${readerChapter + 1} de ${book.chapters.length}`;

  $('prevPage').disabled = readerPage === 0 && readerChapter === 0;

  $('nextPage').textContent =
    readerPage < pages - 1
      ? 'Siguiente →'
      : readerChapter < book.chapters.length - 1
        ? 'Siguiente capítulo →'
        : 'Fin del libro';
}

$('prevPage').onclick = () => {
  const book = readerBook();
  if (!book) return;

  if (readerPage > 0) {
    readerPage--;
  } else if (readerChapter > 0) {
    readerChapter--;

    const words = (book.chapters[readerChapter].text || '')
      .trim().split(/\s+/).filter(Boolean);

    readerPage = Math.max(0, Math.ceil(words.length / 210) - 1);
  }

  renderReader();
};

$('nextPage').onclick = () => {
  const book = readerBook();
  if (!book) return;

  const words = (book.chapters[readerChapter].text || '')
    .trim().split(/\s+/).filter(Boolean);

  const pages = Math.max(1, Math.ceil(words.length / 210));

  if (readerPage < pages - 1) {
    readerPage++;
  } else if (readerChapter < book.chapters.length - 1) {
    readerChapter++;
    readerPage = 0;
  } else {
    toast('Has llegado al final del libro.');
    return;
  }

  renderReader();
};

$('saveProgress').onclick = () => saveReadingProgress(true);

$('closeReader').onclick = () => {
  saveReadingProgress(false);
  stopAudioPlayback('Lectura cerrada.');

  if (isSharedReader) {
    isSharedReader = false;
    sharedReaderBook = null;

    document.body.classList.remove('reader-guest');
    showView('home');
  } else {
    saveAll();
    openDetail(readerBookId);
  }
};

$('readerTheme').onchange = () => {
  setTheme($('readerTheme').value);

  if (user) {
    user.color = $('readerTheme').value;
    localStorage.setItem(USER_STORE, JSON.stringify(user));
  }
};

/* =========================================
   ELIMINAR LIBROS
========================================= */

function deleteBook(id) {
  const book = bookById(id);
  if (!book) return;

  if (!confirm(
    '¿Seguro que deseas borrar «' + book.title +
    '» y todos sus capítulos? Esta acción no se puede deshacer.'
  )) {
    return;
  }

  stopAudioPlayback();

  books = books.filter(item => item.id !== id);

  saveAll();
  showView('books');

  toast('Libro eliminado.');
}

/* =========================================
   CALIFICACIONES
========================================= */

function openRate(id) {
  currentBookId = id;
  ratingValue = 0;

  document.querySelectorAll('#ratingStars button').forEach(button => {
    button.classList.remove('selected');
  });

  $('ratingLabel').textContent = 'Selecciona una calificación';
  $('rateModal').classList.remove('hidden');
}

document.querySelectorAll('#ratingStars button').forEach(button => {
  button.onclick = () => {
    ratingValue = Number(button.dataset.rate);

    document.querySelectorAll('#ratingStars button').forEach(star => {
      star.classList.toggle(
        'selected',
        Number(star.dataset.rate) <= ratingValue
      );
    });

    $('ratingLabel').textContent = [
      '',
      'No me gustó',
      'Podría mejorar',
      'Está bien',
      'Me gustó mucho',
      '¡Me encantó!'
    ][ratingValue];
  };
});

$('saveRating').onclick = () => {
  if (!ratingValue) {
    toast('Selecciona de una a cinco estrellas.');
    return;
  }

  const book = bookById(currentBookId);
  if (!book) return;

  if (!Array.isArray(book.ratings)) {
    book.ratings = [];
  }

  book.ratings.push(ratingValue);

  saveAll();

  $('rateModal').classList.add('hidden');

  openDetail(currentBookId);
  toast('¡Gracias por calificar!');
};

/* =========================================
   CERRAR VENTANAS
========================================= */

document.querySelectorAll('[data-close]').forEach(button => {
  button.onclick = () => {
    const target = $(button.dataset.close);
    if (target) target.classList.add('hidden');
  };
});

/* =========================================
   BUSCADOR Y ACCESO POR CÓDIGO
========================================= */

$('searchBooks').oninput = renderBooks;

$('accessBookButton').onclick = accessBookByCode;

$('accessBookCode').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    accessBookByCode();
  }
});

/* =========================================
   INICIALIZACIÓN
========================================= */

ensureBookCodes();

setTheme(
  localStorage.getItem('miBiblioteca_theme') ||
  user?.color ||
  'lavender'
);

if (user) {
  applyUser();
} else {
  $('welcome').classList.remove('hidden');
  $('app').classList.add('hidden');
}