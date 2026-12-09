/*
 * Infinite scroll articoli - pasqualepillitteri.it
 *
 * Carica fino a 5 articoli successivi quando il lettore arriva in fondo.
 * Il primo caricamento richiede che il lettore abbia superato il 70% dell'articolo
 * originale: chi rimbalza non genera traffico.
 *
 * Degradazione: senza IntersectionObserver o senza fetch il modulo esce subito
 * e la pagina resta identica.
 */
(function () {
	'use strict';

	var container = document.getElementById('pp-infinite');
	var sentinel = document.getElementById('pp-infinite-sentinel');
	var statusEl = document.getElementById('pp-infinite-status');
	if (!container || !sentinel) return;
	if (!('IntersectionObserver' in window) || typeof window.fetch !== 'function') return;

	var queue;
	try {
		queue = JSON.parse(container.getAttribute('data-queue') || '[]');
	} catch (e) {
		return;
	}
	if (!queue.length) return;

	var lang = parseInt(container.getAttribute('data-lang'), 10) || 2;
	var MAX_ARTICLES = 5;
	var MAX_ERRORS = 3;
	var FETCH_TIMEOUT_MS = 12000; // una richiesta appesa non deve bloccare il bottone per sempre

	var loaded = 0;
	var errors = 0;
	var busy = false;
	var readGateOpen = false;
	var disabled = false;
	var btnFocusedBeforeLoad = false; // vedi setDone(): il bottone perde il focus quando viene disabilitato
	var itemAttempts = {}; // id articolo -> numero di tentativi falliti, per scartare quelli irrecuperabili

	// Save-Data o preferenza per traffico ridotto: nessun autoload, solo bottone.
	var saveData = (navigator.connection && navigator.connection.saveData === true) ||
		(window.matchMedia && window.matchMedia('(prefers-reduced-data: reduce)').matches);

	// Etichette per tutte le 14 lingue servite dal sito (mappa id->lingua in
	// admin/generate-sitemap.php). L'inglese resta il fallback per id ignoti.
	var LABELS = {
		1: { next: 'Load next article', archive: 'Browse all articles', retry: 'Retry' },
		2: { next: 'Carica prossimo articolo', archive: 'Vedi tutti gli articoli', retry: 'Riprova' },
		3: { next: 'Charger l’article suivant', archive: 'Voir tous les articles', retry: 'Réessayer' },
		4: { next: 'Cargar el siguiente artículo', archive: 'Ver todos los artículos', retry: 'Reintentar' },
		5: { next: 'Nächsten Artikel laden', archive: 'Alle Artikel ansehen', retry: 'Erneut versuchen' },
		6: { next: 'Sonraki makaleyi yükle', archive: 'Tüm makalelere göz at', retry: 'Tekrar dene' },
		7: { next: 'Загрузить следующую статью', archive: 'Смотреть все статьи', retry: 'Повторить' },
		8: { next: '加载下一篇文章', archive: '浏览所有文章', retry: '重试' },
		9: { next: 'Carregar próximo artigo', archive: 'Ver todos os artigos', retry: 'Tentar novamente' },
		10: { next: '次の記事を読み込む', archive: 'すべての記事を見る', retry: '再試行' },
		11: { next: 'Muat artikel berikutnya', archive: 'Lihat semua artikel', retry: 'Coba lagi' },
		12: { next: 'Wczytaj następny artykuł', archive: 'Zobacz wszystkie artykuły', retry: 'Spróbuj ponownie' },
		13: { next: 'Volgend artikel laden', archive: 'Alle artikelen bekijken', retry: 'Opnieuw proberen' },
		14: { next: 'अगला लेख लोड करें', archive: 'सभी लेख देखें', retry: 'पुनः प्रयास करें' }
	};
	var L = LABELS[lang] || LABELS[1];

	var ARCHIVE_URL = (function () {
		var prefixes = { 1: '/en', 2: '', 3: '/fr', 4: '/es', 5: '/de', 6: '/tr', 7: '/ru',
			8: '/zh', 9: '/pt', 10: '/ja', 11: '/id', 12: '/pl', 13: '/nl', 14: '/hi' };
		return (prefixes[lang] || '') + '/news';
	})();

	// --- Bottone manuale, sempre presente come fallback accessibile ---
	var btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'pp-inf-btn';
	btn.textContent = L.next;
	btn.addEventListener('click', function () { loadNext(); });
	sentinel.parentNode.insertBefore(btn, sentinel);

	function setDone(message, href) {
		// btn viene disabilitato a ogni loadNext() (:btn.disabled = true), e un
		// elemento disabilitato perde il focus verso <body> per comportamento
		// standard HTML. Quando setDone() viene chiamata, e' sempre dopo un
		// fetch asincrono, quindi document.activeElement non e' piu' il
		// bottone anche se l'utente lo aveva appena premuto da tastiera.
		// Usiamo il flag catturato in loadNext(), prima di disabilitarlo.
		var hadFocus = btnFocusedBeforeLoad;
		btn.remove();
		io.disconnect();
		var a = document.createElement('a');
		a.className = 'pp-inf-done';
		a.href = href;
		a.textContent = message;
		sentinel.parentNode.insertBefore(a, sentinel);
		if (hadFocus) a.focus();
	}

	// Macrotask, NON requestIdleCallback: mentre il lettore scorre il browser
	// e' raramente idle e l'inserimento slittava fino al timeout (1,2s), cioe'
	// proprio quando il lettore sta arrivando in fondo. Risultato: lo swipe
	// sbatteva sulla fine della pagina e ripartiva solo a articolo arrivato.
	// Serve solo uscire dalla catena di promise (vedi loadNext), non aspettare.
	function nextTask(fn) {
		setTimeout(fn, 0);
	}

	// Unico punto di gestione errore, per fetch fallita, payload invalido o
	// eccezione durante la costruzione del nodo articolo (mai dopo che e'
	// stato appeso al DOM: vedi il commento nel "punto di non ritorno" in
	// inject()). Due proprieta' da bilanciare:
	// - retry immediato sullo STESSO articolo, cosi' "Riprova" (L.retry)
	//   ricarica davvero l'articolo fallito e non un altro;
	// - un singolo articolo irrecuperabile (es. depubblicato: 404 stabile)
	//   non deve spegnere la funzione per il lettore. Dopo il secondo
	//   fallimento sullo stesso id lo scartiamo e si passa all'articolo
	//   successivo, se la coda ne ha ancora.
	// errors conta i fallimenti totali (indipendentemente dall'id) ed e' il
	// circuit breaker per problemi non legati al singolo articolo (rete giu',
	// endpoint in errore): a MAX_ERRORS ci si ferma comunque sul link archivio.
	function handleLoadError(item) {
		busy = false;

		var attempts = (itemAttempts[item.id] || 0) + 1;
		itemAttempts[item.id] = attempts;

		if (attempts < 2) {
			// Primo fallimento per questo articolo: puo' essere transitorio
			// (rete, 5xx), quindi consuma il budget errori globale, che e' il
			// circuit breaker per problemi non legati al singolo articolo.
			errors++;
			if (errors >= MAX_ERRORS) {
				disabled = true;
				setDone(L.archive, ARCHIVE_URL);
				return;
			}
			// Torna in testa alla coda, bottone su "Riprova".
			queue.unshift(item);
			btn.disabled = false;
			btn.textContent = L.retry;
			return;
		}

		// Secondo fallimento sullo stesso articolo: lo scartiamo (non torna
		// in coda) e si riparte dal successivo, se c'e'. Il fallimento e'
		// gia' attribuito a questo id specifico (vedi itemAttempts sopra),
		// non e' sintomo di un problema di rete/endpoint: non consuma il
		// budget errori globale, altrimenti due articoli depubblicati in
		// coda (o uno depubblicato piu' un errore transitorio) spegnerebbero
		// la funzione anche con articoli validi ancora da caricare.
		btn.disabled = false;
		if (!queue.length) {
			disabled = true;
			setDone(L.archive, ARCHIVE_URL);
		} else {
			btn.textContent = L.next;
		}
	}

	function loadNext() {
		if (busy || disabled || loaded >= MAX_ARTICLES || !queue.length) return;
		// Catturato PRIMA di disabilitare il bottone: un elemento disabilitato
		// perde il focus, quindi va salvato ora per poterlo restituire in
		// setDone() a caricamento concluso (vedi Important review round 2).
		btnFocusedBeforeLoad = (document.activeElement === btn);
		busy = true;
		btn.disabled = true;

		var item = queue.shift();
		var url = '/api/article-fragment.php?id=' + encodeURIComponent(item.id) +
			'&lang=' + encodeURIComponent(lang);

		var controller = (typeof AbortController === 'function') ? new AbortController() : null;
		var timer = controller ? setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS) : null;

		fetch(url, { credentials: 'same-origin', signal: controller ? controller.signal : undefined })
			.then(function (r) {
				if (timer) clearTimeout(timer);
				if (!r.ok) throw new Error('HTTP ' + r.status);
				return r.json();
			})
			.then(function (data) {
				if (!data || !data.success || !data.html) throw new Error('payload non valido');
				errors = 0;
				// setTimeout esce dalla catena di promise: un
				// eventuale errore di costruzione del nodo va gestito dentro inject()
				// stessa (vedi li'), non qui, altrimenti un'eccezione post-injection
				// (es. un listener di terzi sull'evento 'pp:article-injected')
				// finirebbe per rimettere l'item in coda e duplicarlo al retry.
				nextTask(function () { inject(data, item); });
			})
			.catch(function () {
				if (timer) clearTimeout(timer);
				handleLoadError(item);
			});
	}

	function inject(data, item) {
		var art;
		try {
			art = document.createElement('article');
			art.className = 'pp-inf-article';
			art.setAttribute('data-id', data.id);
			art.setAttribute('data-url', data.url);
			art.setAttribute('data-title', data.title);
			art.setAttribute('data-lang', lang);

			var h = document.createElement('h2');
			h.className = 'pp-inf-title';
			var a = document.createElement('a');
			a.href = data.url;
			a.textContent = data.title;
			h.appendChild(a);
			art.appendChild(h);

			// data.html arriva dal nostro endpoint /api/article-fragment.php, che
			// rilegge lo stesso contenuto gia' pubblicato in DB e reso dalla pagina
			// articolo standard (_inc.article-body.php): nessun input di terzi qui.
			var body = document.createElement('div');
			body.innerHTML = data.html;
			art.appendChild(body);
		} catch (e) {
			// Fallito PRIMA di toccare il DOM live (container.appendChild non e'
			// ancora stato chiamato): nessun nodo e' stato appeso, quindi
			// rimettere l'item in coda per il retry e' sicuro, non produce
			// duplicati.
			handleLoadError(item);
			return;
		}

		// Punto di non ritorno: da qui l'articolo entra nel DOM. Qualunque
		// problema successivo (es. un listener di terzi sull'evento sotto) non
		// deve piu' rimettere l'item in coda: un retry duplicherebbe il nodo
		// gia' presente con lo stesso data-id.
		try {
			container.appendChild(art);
		} catch (e) {
			// appendChild e' atomico: se lancia, il nodo non e' entrato nel
			// DOM, quindi non siamo davvero oltre il punto di non ritorno.
			// E' sicuro trattarlo come il fallimento di costruzione sopra,
			// stesso path di retry, senza rischio di doppio append. Senza
			// questo catch un'eccezione qui lascerebbe busy=true e il
			// bottone disabilitato per sempre (vedi handleLoadError per il
			// ripristino).
			handleLoadError(item);
			return;
		}
		// Auto Ads (_inc.header.php): il MutationObserver globale su
		// document.body (funzione ripulisci()) copre i chip gia' inseriti
		// dentro table/pre/figure/blockquote nei nodi appesi qui, ma
		// marcaZoneSenzaChip() (che marca in anticipo quelle zone con
		// google-anno-skip, cosi' Ad Intents non ci mette chip) gira una
		// sola volta dentro avvia(), sul caricamento pagina, e interroga
		// solo i .post-content gia' presenti in quel momento: NON e' dentro
		// il MutationObserver. Senza richiamarla qui, gli articoli iniettati
		// dall'infinite scroll restano privi della marcatura e i chip
		// possono finire dentro le loro tabelle/blocchi di codice. E'
		// esposta globalmente da _inc.header.php proprio per questo caso.
		try {
			if (typeof window.ppMarcaZoneSenzaChip === 'function') window.ppMarcaZoneSenzaChip();
		} catch (e) { /* un errore qui non deve rompere l'infinite scroll */ }
		// Gli slot pubblicitari manuali (_inc.ads-config.php) sono un caso
		// diverso e non coperto: quello script gira una sola volta al
		// caricamento della pagina e interroga solo il primo `.post-content`,
		// quindi negli articoli iniettati qui semplicemente non compaiono
		// (nessuna duplicazione, nessuna rottura, solo assenza).
		loaded++;
		busy = false;
		btn.disabled = false;
		btn.textContent = L.next;

		// #pp-infinite non ha piu' aria-live (leggerebbe ad alta voce l'intero
		// articolo iniettato, senza modo di interromperlo). Annunciamo solo il
		// titolo nella regione di stato dedicata, visivamente nascosta.
		if (statusEl) statusEl.textContent = data.title;

		// Avvisa altri moduli (Task 7/8) che ascoltano questo evento. Un loro
		// eventuale errore non deve essere scambiato per un fallimento della
		// nostra injection (l'articolo e' gia' correttamente nel DOM): isolato
		// nel proprio try/catch, non tocca lo stato di retry/coda.
		try {
			document.dispatchEvent(new CustomEvent('pp:article-injected', { detail: { node: art, data: data } }));
		} catch (e) { /* un listener di terzi non deve rompere l'infinite scroll */ }

		if (loaded >= MAX_ARTICLES || !queue.length) {
			setDone(L.archive, ARCHIVE_URL);
		}
	}

	// --- Gate di lettura: il primo fetch parte solo dopo il 70% dell'articolo originale ---
	var original = document.querySelector('.post-content');
	var readGateTicking = false;

	// Le pagine articolo non scrollano sempre sulla finestra: il sistema di
	// transizioni SPA puo' mettere lo scroll reale dentro un antenato con
	// overflow-y:auto/scroll (es. section.pt-page-single), nel qual caso
	// window.scrollY resta fermo a 0 per tutta la lettura e window non
	// riceve mai eventi 'scroll' generati da quel contenitore (non risalgono).
	// Risaliamo da .post-content verso l'alto cercando il primo antenato
	// scrollabile con contenuto piu' alto della propria area visibile; se
	// non c'e' (caso normale, o altre pagine/varianti del sito) ricadiamo
	// su window/documentElement, comportamento identico a prima.
	function findScrollHost(fromEl) {
		var node = fromEl && fromEl.parentElement;
		while (node && node !== document.documentElement && node !== document.body) {
			var cs = window.getComputedStyle(node);
			if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
				return node;
			}
			node = node.parentElement;
		}
		return null;
	}
	// Rilevazione iniziale: puo' risultare null anche quando in realta' un
	// contenitore scrollabile esiste, se il sistema di transizioni SPA del
	// sito applica overflow-y:auto DOPO l'init di questo script (verificato
	// in produzione: al momento di questa riga section.pt-page-single ha
	// ancora overflow-y:visible). Per questo checkReadGate() sotto rifa'
	// sempre la rilevazione ad ogni scroll reale, invece di fidarsi di
	// questo valore congelato all'avvio.
	var scrollHost = original ? findScrollHost(original) : null;

	function viewportHeight() {
		// getBoundingClientRect() resta relativo al viewport anche con uno
		// scrollHost intermedio: quello che cambia e' l'altezza dell'area
		// visibile reale, che e' quella dello scrollHost quando c'e'.
		return scrollHost ? scrollHost.clientHeight : window.innerHeight;
	}

	// L'observer della sentinella va ricostruito ogni volta che scrollHost
	// cambia, perche' il "root" di un IntersectionObserver e' immutabile
	// dopo la costruzione: se al momento della creazione lo scrollHost non
	// era ancora noto (caso normale con questo sito, vedi sopra), il root
	// resterebbe sbagliato per sempre senza questa ricostruzione. La
	// funzione e' idempotente e sicura da richiamare piu' volte: disconnette
	// il vecchio observer (se esiste) e ne osserva uno nuovo sulla stessa
	// sentinella con il root aggiornato.
	function sentinelObserverCallback(entries) {
		for (var i = 0; i < entries.length; i++) {
			if (!entries[i].isIntersecting) continue;
			// return (non continue): con un solo sentinel osservato e' equivalente,
			// ma esce anche dal for prima di valutare eventuali altre entries se
			// saveData o il gate non e' ancora aperto, invece di continuare il giro.
			if (saveData) return;      // solo bottone manuale
			if (!readGateOpen) return; // non ha ancora letto abbastanza
			loadNext();
		}
	}
	function rebuildSentinelObserver() {
		if (io) io.disconnect();
		// Anticipo in percentuale dell'altezza del root (4 schermate), non 800px
		// fissi: sotto la sentinella restano ~70px di pagina e con 800px il fetch
		// partiva a ~600px dalla fine (misurato su mobile 375x812), meno di un
		// secondo di swipe. L'articolo deve essere nel DOM PRIMA che il lettore
		// arrivi in fondo. Iniettare prima e' innocuo: annunci (buildSlot), view
		// e cambio URL degli articoli iniettati scattano solo quando sono visibili.
		io = new IntersectionObserver(sentinelObserverCallback, { root: scrollHost || null, rootMargin: '400% 0px' });
		io.observe(sentinel);
	}

	// IntersectionObserver notifica solo i CAMBI di intersezione, non lo stato
	// corrente. Se la sentinella e' gia' dentro il rootMargin di anticipo quando
	// io.observe(sentinel) parte (articolo corto, finestra alta, o lettore
	// arrivato via ancora gia' in fondo pagina), la callback scatta una volta
	// sola, trova il gate chiuso e non richiama piu' nulla: l'apertura
	// successiva del gate non genera un nuovo evento di intersezione, quindi
	// l'autoload resterebbe bloccato per il resto della sessione. Ogni ramo
	// che apre il gate richiama questa funzione, che forza una rivalutazione
	// dello stato corrente della sentinella (unobserve+observe fa ripartire
	// l'osservazione, e IntersectionObserver invia sempre un callback iniziale
	// con lo stato presente del target appena osservato). Se la sentinella non
	// e' nel rootMargin (il caso normale di chi sta ancora leggendo, lontano
	// dal fondo pagina) il callback arriva con isIntersecting:false e la
	// callback di io lo ignora: nessun caricamento indesiderato per chi il
	// gate lo apre scorrendo normalmente. Guardia su "io": al primissimo giro
	// (chiamata iniziale di checkReadGate() prima che "io" sia stato
	// costruito piu' sotto) non c'e' ancora nulla da rivalutare, e non serve:
	// se il gate si apre gia' li', io.observe(sentinel) verra' chiamato dopo
	// con readGateOpen gia' vero, quindi il suo stesso callback iniziale
	// bastera'. readGateOpen passa da false a true una sola volta (guardia in
	// cima a checkReadGate), quindi questa rivalutazione scatta al massimo
	// una volta per pagina.
	function reevaluateSentinelOnGateOpen() {
		if (io) {
			io.unobserve(sentinel);
			io.observe(sentinel);
		}
	}

	function checkReadGate() {
		readGateTicking = false;
		if (readGateOpen || !original) return;

		// Rifacciamo la rilevazione del contenitore ad ogni chiamata
		// (throttled via rAF: al massimo una volta per frame di scroll
		// reale, costo trascurabile), invece di fidarci del valore
		// congelato all'avvio: e' l'unico modo per accorgerci che il
		// sistema di transizioni SPA ha reso scrollabile un contenitore che
		// non lo era ancora quando questo script e' partito.
		var freshHost = original ? findScrollHost(original) : null;
		if (freshHost !== scrollHost) {
			scrollHost = freshHost;
			rebuildSentinelObserver();
		}

		var rect = original.getBoundingClientRect();
		var distance = original.offsetHeight - viewportHeight();

		if (distance <= 0) {
			// Articolo piu' corto della viewport: non c'e' una % di scroll
			// misurabile sul solo .post-content. Aprire subito il gate
			// armerebbe l'autoload a zero scroll per chi rimbalza. Misuriamo
			// invece la progressione sull'intero documento (che include le
			// sezioni sotto l'articolo, newsletter/rating/related), cosi' il
			// gate resta chiuso finche' non c'e' stato uno scroll reale.
			// Con scrollHost lo scroll "documento" e' quello del contenitore,
			// non quello della finestra.
			var docScrollHeight = scrollHost ? scrollHost.scrollHeight : document.documentElement.scrollHeight;
			var docDistance = docScrollHeight - viewportHeight();
			if (docDistance <= 0) { readGateOpen = true; reevaluateSentinelOnGateOpen(); return; } // niente da scrollare: gia' tutto visibile
			var docScrollTop = scrollHost ? scrollHost.scrollTop : window.scrollY;
			var docPct = docScrollTop / docDistance;
			if (docPct >= 0.7) {
				readGateOpen = true;
				document.removeEventListener('scroll', onReadScroll, true);
				reevaluateSentinelOnGateOpen();
			}
			return;
		}

		if ((-rect.top / distance) >= 0.7) {
			readGateOpen = true;
			document.removeEventListener('scroll', onReadScroll, true);
			reevaluateSentinelOnGateOpen();
		}
	}

	// Throttle con requestAnimationFrame (stesso pattern della reading progress
	// bar in single.php, script #reading-progress): niente
	// getBoundingClientRect()/scrollHeight ad ogni evento di scroll, un
	// reflow al massimo per frame.
	function onReadScroll() {
		if (!readGateTicking) {
			readGateTicking = true;
			window.requestAnimationFrame(checkReadGate);
		}
	}

	if (original) {
		// Capture phase su document, non su scrollHost/window: in fase di
		// cattura l'evento attraversa il documento dall'alto PRIMA di
		// raggiungere il target reale, quindi un listener qui intercetta lo
		// scroll di QUALSIASI elemento della pagina (window o un
		// contenitore interno con overflow-y:auto/scroll), a prescindere da
		// quale sia in un dato momento e da quando il sistema di
		// transizioni SPA lo rende scrollabile. Gli eventi 'scroll' non
		// fanno bubbling, quindi un listener in fase di bubbling su
		// document non li riceverebbe mai: capture:true e' necessario, non
		// opzionale.
		document.addEventListener('scroll', onReadScroll, true);
		checkReadGate();
	} else {
		// .post-content non trovato: nessun gate di lettura possibile.
		// Non apriamo il gate (che avvierebbe l'autoload subito, anche per
		// chi rimbalza): l'autoload resta bloccato, ma il bottone manuale
		// funziona comunque perche' non dipende da readGateOpen.
		readGateOpen = false;
	}

	// root: scrollHost quando c'e' un contenitore scrollabile intermedio,
	// altrimenti null (default = viewport). Con root:null il rootMargin di
	// anticipo espande il rettangolo del VIEWPORT, ma il browser clippa
	// comunque l'intersezione sui confini reali del contenitore scrollabile
	// (0 margine li'): l'anticipo finirebbe per non avere quasi
	// effetto pratico. Passando lo scrollHost come root, il rootMargin
	// espande il rettangolo del contenitore stesso, ripristinando l'anticipo
	// di caricamento voluto. var io dichiarata qui (non inizializzata):
	// rebuildSentinelObserver() la costruisce, sia ora sia di nuovo piu'
	// avanti se checkReadGate() scopre lo scrollHost solo durante la
	// lettura (vedi commento su rebuildSentinelObserver piu' sopra).
	var io;
	rebuildSentinelObserver();

	// --- URL, titolo e page_view GA4 sull'articolo attivo ---
	var originalUrl = window.location.href;
	var originalTitle = document.title;
	var currentUrl = originalUrl;
	// L'URL originale ha gia' ricevuto il suo page_view GA4 al caricamento
	// normale della pagina (fuori da questo modulo). Pre-popolare la mappa
	// evita che activate(originalUrl, ...), chiamata da backIo quando il
	// lettore risale sopra il primo articolo iniettato, ne invii un secondo
	// duplicato per la stessa pagina.
	var sentPageViews = {};
	sentPageViews[originalUrl] = true;

	function activate(url, title) {
		if (url === currentUrl) return;
		currentUrl = url;
		try {
			history.replaceState(history.state, '', url);
		} catch (e) { /* replaceState puo' fallire su alcuni browser in iframe */ }
		document.title = title;
		if (!sentPageViews[url] && typeof window.gtag === 'function') {
			sentPageViews[url] = true;
			window.gtag('event', 'page_view', { page_location: url, page_title: title });
		}
	}

	// canonical, og:* e hreflang NON vengono toccati: i bot non scrollano, e
	// modificarli creerebbe un mismatch tra canonical e og:url in condivisione.

	// titleIo e backIo restano attivi (mai disconnessi) per l'intera vita
	// della pagina: a differenza di io/viewIo, che si spengono quando la
	// coda si esaurisce, l'utente puo' continuare a scorrere su e giu' tra
	// gli articoli gia' iniettati anche dopo che setDone() ha rimpiazzato
	// il bottone con il link all'archivio, e URL/titolo devono continuare
	// a seguirlo in entrambe le direzioni.
	var titleIo = new IntersectionObserver(function (entries) {
		for (var i = 0; i < entries.length; i++) {
			var e = entries[i];
			if (!e.isIntersecting) continue;
			var art = e.target.closest('.pp-inf-article');
			if (!art) continue;
			activate(art.getAttribute('data-url'), art.getAttribute('data-title'));
		}
	// Stesso ragionamento di "io" sopra: root:scrollHost fa si' che il
	// -70% del rootMargin sia calcolato sull'altezza reale del contenitore
	// in cui gli articoli scorrono, non su quella (spesso diversa, qui
	// addirittura non scrollante) del viewport.
	}, { root: scrollHost || null, rootMargin: '0px 0px -70% 0px' });

	// Tornando sopra il primo articolo iniettato, ripristina URL e titolo originali.
	var backIo = new IntersectionObserver(function (entries) {
		for (var i = 0; i < entries.length; i++) {
			if (entries[i].isIntersecting) {
				currentUrl = '';
				activate(originalUrl, originalTitle);
			}
		}
	}, { root: scrollHost || null, rootMargin: '0px 0px -70% 0px' });
	if (original) backIo.observe(original);

	// --- Conteggio view dopo 8 secondi di visibilita' ---
	var viewTimers = {};
	var viewSent = {};

	var viewIo = new IntersectionObserver(function (entries) {
		for (var i = 0; i < entries.length; i++) {
			var e = entries[i];
			var art = e.target;
			var id = art.getAttribute('data-id');
			if (viewSent[id]) continue;

			if (e.isIntersecting) {
				viewTimers[id] = setTimeout(function (articleId) {
					return function () {
						viewSent[articleId] = true;
						delete viewTimers[articleId];
						fetch('/api/track-view.php', {
							method: 'POST',
							credentials: 'same-origin',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({ id: parseInt(articleId, 10), lang: lang }),
							keepalive: true
						}).catch(function () { /* il conteggio view non e' critico */ });
					};
				}(id), 8000);
			} else if (viewTimers[id]) {
				clearTimeout(viewTimers[id]);
				delete viewTimers[id];
			}
		}
	// threshold 0 (esplicito, non il default implicito): isIntersecting
	// diventa true appena una qualsiasi parte dell'articolo e' a schermo,
	// non quando raggiunge una certa percentuale della SUA area totale.
	// Con threshold: 0.5 il rapporto e' intersezione/altezza-totale-del-
	// target: per un articolo piu' alto della finestra (praticamente
	// sempre, con immagini e paragrafi multipli) quel rapporto non supera
	// mai 0.5 e il timer non parte mai. Con threshold 0 il timer segue la
	// permanenza a schermo dell'articolo per l'intera durata dello scroll
	// (dall'ingresso all'uscita completa), non solo un istante iniziale:
	// funziona sia per articoli lunghi sia per articoli piu' corti della
	// finestra. Uno scroll veloce che attraversa l'articolo lo fa entrare
	// e uscire in meno di 8s: il ramo "else" sopra cancella il timer prima
	// che scada, quindi non viene conteggiato. Il rischio opposto (troppi
	// timer simultanei durante uno scroll veloce su piu' articoli) resta
	// limitato: dato che gli articoli sono tipicamente piu' alti della
	// finestra, al massimo 1-2 possono essere contemporaneamente "in
	// parte visibili" ai bordi; anche nel caso limite di articoli molto
	// corti che risultano tutti visibili insieme per 8s continuativi, si
	// tratta di una lettura reale (non di uno scroll di passaggio) e le
	// richieste risultanti restano comunque entro il burst 5 di nginx,
	// che coincide non a caso con MAX_ARTICLES.
	// root: scrollHost per coerenza con gli altri tre observer: la
	// visibilita' va giudicata rispetto al contenitore che scrolla
	// davvero, non al viewport quando sono cose diverse.
	}, { root: scrollHost || null, threshold: 0 });

	document.addEventListener('pp:article-injected', function (ev) {
		var art = ev.detail.node;
		viewIo.observe(art);
		var h = art.querySelector('.pp-inf-title');
		if (h) titleIo.observe(h);
	});

	// --- Spazi pubblicitari negli articoli iniettati ---
	//
	// Lo script ads in single.php (_inc.ads-config.php) gira una volta sola al
	// caricamento pagina e opera solo sul primo `.post-content`: gli articoli
	// iniettati qui restavano privi di monetizzazione. Riusiamo la sua identica
	// buildSlot() (esposta su window.ppAdInjected proprio per questo, vedi
	// commento in single.php) invece di duplicarne la logica di riempimento
	// (campagna venduta -> AdSense -> house ad, IntersectionObserver di lazy
	// fill, contatori houseLeft/houseShown condivisi con l'articolo originale).
	//
	// Densita' ridotta rispetto all'originale (fino a 5 slot + multiplex):
	// replicarla su fino a 5 articoli iniettati porterebbe a circa 30 unita' in
	// una sola pagina, e Google penalizza quella densita'. Le tre costanti che
	// la governano (max slot per articolo iniettato, tetto totale di pagina,
	// niente multiplex negli iniettati) vivono in _inc.ads-config.php, lette da
	// window.ppAdInjected qui sotto: non sono sparse nel codice.
	document.addEventListener('pp:article-injected', function (ev) {
		try { fillInjectedAdSlots(ev.detail.node, ev.detail.data); } catch (e) { /* un errore qui non deve rompere l'infinite scroll */ }
	});

	function fillInjectedAdSlots(art, data) {
		var cfg = window.ppAdInjected;
		// Assente se lo script ads non e' partito (nessun .post-content) o e'
		// uscito prima di esporsi (articolo originale troppo corto per avere
		// slot propri): nessun annuncio per gli iniettati, nessuna rottura.
		if (!cfg || typeof cfg.buildSlot !== 'function' || typeof cfg.spots !== 'function') return;
		if (cfg.totalSlots >= cfg.pageMaxSlots) return; // tetto di pagina gia' raggiunto

		var body = art.querySelector('.post-content');
		if (!body) return;
		// Solo figli diretti, come nello script originale: esclude i <p> annidati
		// in box, blockquote e card gia' presenti nel frammento.
		var ps = body.querySelectorAll(':scope > p');
		if (!ps.length) return;

		// Colonne verticali a fianco delle immagini a piena larghezza
		// dell'articolo iniettato: stessa funzione dell'originale
		// (cfg.mountSideAds), quindi stessi gate (unita' configurata, viewport
		// sopra la soglia, immagine larga abbastanza) e stesso riempimento
		// pigro, con un tetto per articolo piu' basso. Vanno prima degli slot
		// in-article perche' la prima e' la posizione piu' in alto
		// dell'articolo: se il tetto di pagina scatta a meta', taglia le
		// posizioni piu' in basso, non quella che il lettore incontra per prima.
		if (typeof cfg.mountSideAds === 'function' && cfg.totalSlots < cfg.pageMaxSlots) {
			var articleIdSide = (data && data.id != null) ? data.id : art.getAttribute('data-id');
			// Due budget distinti: quanti blocchi affiancare in questo articolo e
			// quante unita' restano nel tetto di pagina (un blocco ne consuma due
			// quando ha anche la colonna sinistra).
			cfg.totalSlots += cfg.mountSideAds(
				body,
				'side_inj_' + articleIdSide,
				cfg.sideMaxPerArticle || 0,
				cfg.pageMaxSlots - cfg.totalSlots
			);
		}

		var remaining = cfg.pageMaxSlots - cfg.totalSlots;
		var maxHere = Math.min(cfg.maxSlotsPerArticle, remaining);
		if (maxHere <= 0) return;

		var positions = cfg.spots(ps.length, maxHere);
		if (!positions.length) return;

		// L'id dell'articolo iniettato entra nell'id dello slot: senza, due
		// articoli iniettati genererebbero entrambi 'inarticle_1' nello stesso
		// DOM, con id duplicati e data-cta-track-link ambiguo tra i due.
		var articleId = (data && data.id != null) ? data.id : art.getAttribute('data-id');

		positions.forEach(function (afterP, idx) {
			if (cfg.totalSlots >= cfg.pageMaxSlots) return; // il tetto e' di pagina: si ricontrolla ad ogni slot, non solo all'ingresso
			var anchor = ps[afterP - 1];
			if (!anchor) return;
			// soldRepeat (default false, vedi _inc.ads-config.php): con l'id
			// dell'articolo originale ('inarticle_1'/'inarticle_2') una campagna
			// venduta la' potrebbe fare match anche qui e ripetersi in pagina;
			// con l'id univoco qui sotto non fa mai match, quindi lo slot ricade
			// su AdSense/house ad e la campagna resta visibile una sola volta.
			var slotId = cfg.soldRepeat
				? ('inarticle_' + (idx + 1))
				: ('inarticle_inj_' + articleId + '_' + (idx + 1));
			// cfg.unit e' l'unita' dedicata agli iniettati (vedi single.php):
			// senza, buildSlot() ricadrebbe su quella dell'articolo originale e
			// i due gruppi finirebbero indistinguibili nel report AdSense.
			var box = cfg.buildSlot(slotId, null, false, { unit: cfg.unit });
			if (!box) return;
			anchor.parentNode.insertBefore(box, anchor.nextSibling);
			cfg.totalSlots++;
		});

		// Niente multiplex di coda negli iniettati (cfg.allowMultiplex a false di
		// default): ha senso una volta sola, dove il lettore ha davvero finito,
		// non ad ogni articolo della coda infinita.
		if (cfg.allowMultiplex && cfg.totalSlots < cfg.pageMaxSlots) {
			var endBox = cfg.buildSlot('article_end_inj_' + articleId, 'pp-ad-end');
			if (endBox) { art.appendChild(endBox); cfg.totalSlots++; }
		}
	}
})();
