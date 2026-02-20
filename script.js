const apiKey = '237a5c564b834f3c50cd7e574acde741';
let myMovies = JSON.parse(localStorage.getItem('rouletteList')) || [];

// ─── SLIDER: 13 pasos → minutos reales ───────────────────────────────────────
// step 13 = sin límite (∞), steps 0–12 van de 0 a 180 min en incrementos de 15 min
const SLIDER_STEPS = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, Infinity];

const slider = document.getElementById('durationSlider');
const durationLabel = document.getElementById('durationLabel');

function sliderToMinutes(val) { return SLIDER_STEPS[parseInt(val)]; }

function formatDuration(mins) {
    if (mins === Infinity) return 'Sin límite';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} min`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}min`;
}

function updateSliderFill() {
    const pct = (parseInt(slider.value) / 13) * 100;
    slider.style.background = `linear-gradient(to right, var(--accent) ${pct}%, var(--c3) ${pct}%)`;
}

slider.addEventListener('input', () => {
    const mins = sliderToMinutes(slider.value);
    durationLabel.textContent = formatDuration(mins);
    updateSliderFill();
    refreshWheel();
});

updateSliderFill();

// ─── AUTOCOMPLETE ─────────────────────────────────────────────────────────────
const searchInput = document.getElementById('searchInput');
const suggestionsList = document.getElementById('suggestions');
let suggestTimeout = null;
let selectedSuggestionMovie = null; // full detail object when picked from dropdown

searchInput.addEventListener('input', () => {
    clearTimeout(suggestTimeout);
    const q = searchInput.value.trim();
    if (q.length < 2) { hideSuggestions(); return; }
    suggestTimeout = setTimeout(() => fetchSuggestions(q), 300);
});

searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { hideSuggestions(); addSelectedOrSearch(); }
    if (e.key === 'Escape') hideSuggestions();
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) hideSuggestions();
});

// ─── BÚSQUEDA INTELIGENTE ─────────────────────────────────────────────────────
// Estrategia multi-paso para tolerar errores tipográficos:
// 1. Buscar query original en español
// 2. Si hay pocos resultados, buscar también en inglés
// 3. Si aún hay pocos, generar variaciones fonéticas/tipográficas y reintentar
// 4. Deduplicar y ordenar por popularidad

async function searchTMDB(query, lang = 'es-MX') {
    const url = `https://api.themoviedb.org/3/search/movie?api_key=${apiKey}&language=${lang}&query=${encodeURIComponent(query)}&page=1`;
    const res = await fetch(url);
    const data = await res.json();
    return data.results || [];
}

// Genera variaciones del query para capturar errores tipográficos comunes
function generateVariants(query) {
    const q = query.toLowerCase().trim();
    const variants = new Set();

    // Reemplazos fonéticos comunes (español/inglés)
    const phonetic = [
        [/k/g, 'c'], [/c(?=[ei])/g, 's'], [/sh/g, 's'], [/ck/g, 'k'],
        [/ph/g, 'f'], [/gh/g, 'g'], [/rk/g, 'rc'], [/er$/g, 'ar'],
        [/erk/g, 'arc'], [/w/g, 'v'], [/v/g, 'w'], [/y/g, 'i'],
        [/ie/g, 'y'], [/ou/g, 'u'], [/oo/g, 'u'], [/ai/g, 'ay'],
    ];

    phonetic.forEach(([from, to]) => {
        const variant = q.replace(from, to);
        if (variant !== q) variants.add(variant);
    });

    // Eliminar dobles letras (shhrrek → shrek)
    variants.add(q.replace(/(.)\1+/g, '$1'));

    // Quitar última letra (búsqueda parcial)
    if (q.length > 3) variants.add(q.slice(0, -1));

    // Solo primeras palabras si es query largo
    const words = q.split(' ');
    if (words.length > 1) variants.add(words[0]);

    return [...variants].filter(v => v && v !== q && v.length >= 2);
}

async function fetchSuggestions(query) {
    try {
        // Paso 1: búsqueda directa en español e inglés en paralelo
        const [esResults, enResults] = await Promise.all([
            searchTMDB(query, 'es-MX'),
            searchTMDB(query, 'en-US'),
        ]);

        // Combinar y deduplicar por id, priorizando español
        const seen = new Set();
        let combined = [];
        [...esResults, ...enResults].forEach(m => {
            if (!seen.has(m.id)) { seen.add(m.id); combined.push(m); }
        });

        // Paso 2: si hay pocos resultados, probar variantes tipográficas
        if (combined.length < 3) {
            const variants = generateVariants(query);
            const variantFetches = variants.slice(0, 4).map(v =>
                searchTMDB(v, 'en-US').catch(() => [])
            );
            const variantResults = (await Promise.all(variantFetches)).flat();
            variantResults.forEach(m => {
                if (!seen.has(m.id)) { seen.add(m.id); combined.push(m); }
            });
        }

        // Ordenar por popularidad y mostrar top 6
        combined.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
        renderSuggestions(combined.slice(0, 6));

    } catch { hideSuggestions(); }
}

function renderSuggestions(results) {
    suggestionsList.innerHTML = '';
    if (results.length === 0) { hideSuggestions(); return; }

    results.forEach(movie => {
        const li = document.createElement('li');
        const year = movie.release_date ? movie.release_date.substring(0, 4) : '?';
        const thumb = movie.poster_path
            ? `<img src="https://image.tmdb.org/t/p/w92${movie.poster_path}" alt="">`
            : `<div class="no-thumb">🎬</div>`;
        li.innerHTML = `
            ${thumb}
            <div class="sug-info">
                <span class="sug-title">${movie.title}</span>
                <span class="sug-year">${year}</span>
            </div>
        `;
        li.addEventListener('mousedown', async (e) => {
            e.preventDefault(); // evita que el blur oculte antes de time
            searchInput.value = movie.title;
            hideSuggestions();
            // Fetch details (runtime) before adding
            try {
                const detailRes = await fetch(`https://api.themoviedb.org/3/movie/${movie.id}?api_key=${apiKey}&language=es-MX`);
                const detail = await detailRes.json();
                addMovie(detail);
                searchInput.value = '';
            } catch { alert("Error al obtener detalles de la película."); }
        });
        suggestionsList.appendChild(li);
    });
    suggestionsList.style.display = 'block';
}

function hideSuggestions() {
    suggestionsList.style.display = 'none';
    suggestionsList.innerHTML = '';
}

// ─── BUSCAR Y AGREGAR (botón / Enter sin sugerencia seleccionada) ─────────────
document.getElementById('searchBtn').addEventListener('click', addSelectedOrSearch);

async function addSelectedOrSearch() {
    const query = searchInput.value.trim();
    if (!query) return;
    hideSuggestions();

    try {
        // Buscar en español e inglés en paralelo
        const [esResults, enResults] = await Promise.all([
            searchTMDB(query, 'es-MX'),
            searchTMDB(query, 'en-US'),
        ]);

        const seen = new Set();
        let combined = [];
        [...esResults, ...enResults].forEach(m => {
            if (!seen.has(m.id)) { seen.add(m.id); combined.push(m); }
        });

        // Si aún no hay resultados, intentar variantes
        if (combined.length === 0) {
            const variants = generateVariants(query);
            for (const v of variants.slice(0, 4)) {
                const r = await searchTMDB(v, 'en-US').catch(() => []);
                r.forEach(m => { if (!seen.has(m.id)) { seen.add(m.id); combined.push(m); } });
                if (combined.length > 0) break;
            }
        }

        if (combined.length === 0) { alert("No se encontró esa película."); return; }

        combined.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
        const top = combined[0];
        const detailRes = await fetch(`https://api.themoviedb.org/3/movie/${top.id}?api_key=${apiKey}&language=es-MX`);
        const detail = await detailRes.json();
        addMovie(detail);
        searchInput.value = '';
    } catch (error) {
        console.error(error);
        alert("Error de conexión con la API.");
    }
}

function addMovie(movie) {
    if (myMovies.some(m => m.id === movie.id)) {
        alert("¡Ya tienes esta película en la lista!");
        return;
    }
    myMovies.push(movie);
    saveData();
    updateListUI();
}

// ─── GESTIÓN DE LA LISTA ──────────────────────────────────────────────────────
function updateListUI() {
    const list = document.getElementById('movieList');
    document.getElementById('count').innerText = myMovies.length;
    list.innerHTML = '';

    myMovies.forEach((movie, index) => {
        const li = document.createElement('li');
        const lang = movie.original_language.toUpperCase();
        const duration = movie.runtime ? `${movie.runtime} min` : '? min';

        li.innerHTML = `
            <div class="movie-info-row">
                <span class="movie-title-row">${movie.title}</span>
                <span class="movie-meta-row">⏱ ${duration}</span>
            </div>
            <span class="lang-badge">${lang}</span>
            <button onclick="removeMovie(${index})" class="delete-btn">×</button>
        `;
        list.appendChild(li);
    });

    refreshWheel();
}

window.removeMovie = (index) => {
    myMovies.splice(index, 1);
    saveData();
    updateListUI();
};

window.clearList = () => {
    if (confirm("¿Borrar toda la lista?")) {
        myMovies = [];
        saveData();
        updateListUI();
    }
};

function saveData() {
    localStorage.setItem('rouletteList', JSON.stringify(myMovies));
}

// ─── RULETA CANVAS ────────────────────────────────────────────────────────────
const canvas = document.getElementById('wheelCanvas');
const ctx = canvas.getContext('2d');

// ─── CANVAS DINÁMICO — se ajusta al contenedor ────────────────────────────────
function resizeCanvas() {
    const col = canvas.closest('.wheel-column') || canvas.parentElement;
    const containerW = col.clientWidth  - 60;   // padding lateral
    const containerH = col.clientHeight - 160;  // header ~60px + botón ~52px + padding
    const size = Math.max(280, Math.min(containerW, containerH, 620));
    canvas.width  = size;
    canvas.height = size;
    refreshWheel();
}

// Esperar al layout antes de medir
window.addEventListener('resize', resizeCanvas);
// Llamar tras el primer render
setTimeout(resizeCanvas, 0);

// Variables derivadas (recalculadas en drawWheel)
let SIZE = canvas.width;
let CX = SIZE / 2, CY = SIZE / 2, R = SIZE / 2 - 8;

// Paleta de análogos fríos — paso 1
const colores = ['#3498DB', '#1ABC9C', '#4A6984', '#8E44AD', '#2980B9', '#16A085'];
// Wrapper compatible con la estructura existente (bg + text siempre blanco)
const SEG_COLORS = colores.map(c => ({ bg: c, text: '#FFFFFF' }));

// rotación acumulada de la rueda (en radianes)
let wheelAngle = 0;
let isSpinning = false;
let animFrame = null;

function drawWheel(candidates, angle) {
    SIZE = canvas.width;
    CX = SIZE / 2; CY = SIZE / 2; R = SIZE / 2 - 8;
    ctx.clearRect(0, 0, SIZE, SIZE);

    if (!candidates || candidates.length === 0) {
        // Rueda vacía
        ctx.beginPath();
        ctx.arc(CX, CY, R, 0, Math.PI * 2);
        ctx.fillStyle = '#1e2a35';
        ctx.fill();
        ctx.strokeStyle = '#3d6080';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = '#7a9ab0';
        ctx.font = 'bold 13px DM Sans, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Agrega películas', CX, CY - 10);
        ctx.fillText('para girar 🎬', CX, CY + 12);
        return;
    }

    const n = candidates.length;
    const arc = (Math.PI * 2) / n;
    const fontSize = Math.min(14, Math.max(6, 170 / n));

    // — Segmentos —
    for (let i = 0; i < n; i++) {
        const col = SEG_COLORS[i % SEG_COLORS.length];
        const startA = angle + i * arc;
        const endA   = startA + arc;

        ctx.beginPath();
        ctx.moveTo(CX, CY);
        ctx.arc(CX, CY, R, startA, endA);
        ctx.closePath();
        ctx.fillStyle = col.bg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(31,47,58,0.2)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Texto — blanco con sombra para legibilidad (pasos 3 y 4)
        ctx.save();
        ctx.translate(CX, CY);
        ctx.rotate(startA + arc / 2);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${fontSize}px DM Sans, sans-serif`;
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetX = 1;
        ctx.shadowOffsetY = 1;
        const maxChars = Math.max(6, Math.floor(260 / n));
        const label = candidates[i].title.length > maxChars
            ? candidates[i].title.substring(0, maxChars - 1) + '…'
            : candidates[i].title;
        ctx.fillText(label, R - 14, 0);
        ctx.restore();
    }

    // — Borde exterior —
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, Math.PI * 2);
    ctx.strokeStyle = '#1F2F3A';
    ctx.lineWidth = 5;
    ctx.stroke();

    // — Hub central —
    const hubGrad = ctx.createRadialGradient(CX - 3, CY - 3, 2, CX, CY, 28);
    hubGrad.addColorStop(0, '#EFE6D8');
    hubGrad.addColorStop(0.5, '#C9CED3');
    hubGrad.addColorStop(1, '#6b7a85');
    ctx.beginPath();
    ctx.arc(CX, CY, 28, 0, Math.PI * 2);
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(CX, CY, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#E07A5F';
    ctx.fill();
}

function getCandidates() {
    const langFilter = document.getElementById('langFilter').value;
    const maxMinutes = sliderToMinutes(slider.value);
    const mainLanguages = ['es', 'en'];
    return myMovies.filter(movie => {
        const lang = movie.original_language;
        if (langFilter === 'es' && lang !== 'es') return false;
        if (langFilter === 'en' && lang !== 'en') return false;
        if (langFilter === 'other' && mainLanguages.includes(lang)) return false;
        if (maxMinutes === Infinity) return true;
        const runtime = movie.runtime;
        if (!runtime) return true;
        return runtime <= maxMinutes;
    });
}

function refreshWheel() {
    drawWheel(getCandidates(), wheelAngle);
}

document.getElementById('spinBtn').addEventListener('click', () => {
    if (isSpinning) return;
    const candidates = getCandidates();
    if (candidates.length === 0) {
        alert("No hay películas que cumplan con esos filtros.");
        return;
    }

    document.getElementById('resultPanel').innerHTML = '';
    isSpinning = true;
    document.getElementById('spinBtn').disabled = true;

    // — Calcular ángulo objetivo —
    // El puntero está arriba (12 en punto), equivale a -PI/2 en coordenadas canvas.
    // Los segmentos se dibujan a partir de wheelAngle.
    // El segmento i ocupa [wheelAngle + i*arc, wheelAngle + (i+1)*arc].
    // Para que el centro del segmento ganador quede en -PI/2:
    //   wheelAngle + winnerIndex*arc + arc/2 + extraGiro ≡ -PI/2  (mod 2PI)
    // → extraGiro = -PI/2 - (wheelAngle + winnerIndex*arc + arc/2)  (mod 2PI, positivo)

    const winnerIndex = Math.floor(Math.random() * candidates.length);
    const n = candidates.length;
    const arc = (Math.PI * 2) / n;

    const segMid = wheelAngle + winnerIndex * arc + arc / 2;
    const target = -Math.PI / 2;
    let extra = ((target - segMid) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    if (extra < 0.01) extra = Math.PI * 2; // evitar giro cero

    const fullSpins = (6 + Math.floor(Math.random() * 5)) * Math.PI * 2;
    const totalSpin = fullSpins + extra;

    const startAngle = wheelAngle;
    const endAngle   = wheelAngle + totalSpin;
    const duration   = 4500 + Math.random() * 1500;
    let startTime = null;

    function easeOut(t) {
        // Quintic ease-out: empieza rápido, frena progresivamente
        return 1 - Math.pow(1 - t, 5);
    }

    function tick(ts) {
        if (!startTime) startTime = ts;
        const elapsed = ts - startTime;
        const t = Math.min(elapsed / duration, 1);
        wheelAngle = startAngle + totalSpin * easeOut(t);
        drawWheel(candidates, wheelAngle);

        if (t < 1) {
            animFrame = requestAnimationFrame(tick);
        } else {
            wheelAngle = endAngle;
            isSpinning = false;
            document.getElementById('spinBtn').disabled = false;
            drawWheel(candidates, wheelAngle);
            showResult(candidates[winnerIndex]);
        }
    }

    animFrame = requestAnimationFrame(tick);
});

function showResult(movie) {
    const panel = document.getElementById('resultPanel');
    const poster = movie.poster_path
        ? `https://image.tmdb.org/t/p/w342${movie.poster_path}`
        : null;

    const year = movie.release_date ? movie.release_date.substring(0, 4) : 'N/A';
    const runtime = movie.runtime ? `${movie.runtime} min` : 'N/A';
    const lang = movie.original_language ? movie.original_language.toUpperCase() : 'N/A';
    const rating = movie.vote_average ? movie.vote_average.toFixed(1) : 'N/A';
    const votes = movie.vote_count ? movie.vote_count.toLocaleString() : 'N/A';
    const genres = movie.genres && movie.genres.length
        ? movie.genres.map(g => g.name).join(', ')
        : 'N/A';
    const budget = movie.budget && movie.budget > 0
        ? `$${(movie.budget / 1e6).toFixed(1)}M`
        : 'N/A';
    const revenue = movie.revenue && movie.revenue > 0
        ? `$${(movie.revenue / 1e6).toFixed(1)}M`
        : 'N/A';
    const status = movie.status || 'N/A';
    const tagline = movie.tagline ? `<p class="tagline">"${movie.tagline}"</p>` : '';

    panel.innerHTML = `
        <div class="result-winner-badge">🎬 ¡Esta noche vemos...</div>
        <div class="movie-card">
            <div class="movie-card-poster">
                ${poster
                    ? `<img src="${poster}" alt="${movie.title}">`
                    : `<div class="no-poster">🎬</div>`
                }
            </div>
            <div class="movie-card-info">
                <h2>${movie.title} <span class="year-badge">(${year})</span></h2>
                ${tagline}
                <p class="rating">⭐ ${rating}<span class="votes">/10 · ${votes} votos</span></p>
                <div class="card-meta">
                    <span class="card-tag">⏱ ${runtime}</span>
                    <span class="card-tag">🌐 ${lang}</span>
                    <span class="card-tag">📺 ${status}</span>
                </div>
                <div class="ficha-grid">
                    <div class="ficha-item">
                        <span class="ficha-label">Géneros</span>
                        <span class="ficha-value">${genres}</span>
                    </div>
                    <div class="ficha-item">
                        <span class="ficha-label">Presupuesto</span>
                        <span class="ficha-value">${budget}</span>
                    </div>
                    <div class="ficha-item">
                        <span class="ficha-label">Recaudación</span>
                        <span class="ficha-value">${revenue}</span>
                    </div>
                    <div class="ficha-item">
                        <span class="ficha-label">Idioma original</span>
                        <span class="ficha-value">${lang}</span>
                    </div>
                </div>
                <p class="overview">${movie.overview || 'Sin descripción disponible.'}</p>
            </div>
        </div>
    `;

    // Scroll suave hacia la ficha
    setTimeout(() => {
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 200);
}

// ─── IMPORTAR / EXPORTAR ──────────────────────────────────────────────────────
document.getElementById('exportBtn').addEventListener('click', () => {
    if (myMovies.length === 0) return alert("Lista vacía");
    const dataStr = JSON.stringify(myMovies, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = "mis_peliculas.json";
    a.click();
    URL.revokeObjectURL(url);
});

document.getElementById('importBtn').addEventListener('click', () => {
    document.getElementById('fileInput').click();
});

document.getElementById('fileInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
        try {
            const imported = JSON.parse(event.target.result);
            if (Array.isArray(imported)) {
                let count = 0;
                imported.forEach(m => {
                    if (!myMovies.some(curr => curr.id === m.id)) {
                        myMovies.push(m);
                        count++;
                    }
                });
                saveData();
                updateListUI();
                alert(`Se importaron ${count} películas nuevas.`);
            }
        } catch (err) {
            alert("Error al leer el archivo JSON.");
        }
    };
    reader.readAsText(file);
});

// Init
updateListUI();
document.getElementById('langFilter').addEventListener('change', refreshWheel);


