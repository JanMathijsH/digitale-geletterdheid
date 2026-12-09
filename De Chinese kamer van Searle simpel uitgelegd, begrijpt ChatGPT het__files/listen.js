/*
 * "Ascolta l'articolo" - pasqualepillitteri.it
 * (docs/2026-10-25-ascolta-articolo-tts.md)
 *
 * Legge l'articolo con la voce del browser (Web Speech API) nella lingua
 * dell'articolo: nessuna chiamata esterna, nessun cookie. Il testo arriva gia'
 * pulito dal server (_inc.listen.php) in un <script type="application/json">.
 *
 * Eventi delegati su document: vale anche per gli articoli dell'infinite
 * scroll, iniettati via innerHTML. Un solo articolo letto alla volta.
 *
 * Il testo va alla voce un pezzo alla volta: Chrome interrompe da solo le
 * letture lunghe (~15 s), e cosi' pausa e ripresa sono solo "fermati" e
 * "riparti da questo pezzo". speechSynthesis.pause() su Android cancella
 * tutto, quindi non si usa.
 *
 * Senza speechSynthesis o senza una voce per la lingua il pulsante sparisce.
 * La velocita' viene dal pannello accessibilita' (localStorage pp-a11y.speech).
 */
(function () {
	'use strict';

	var MAX_PIECE = 220;
	var VOICE_WAIT_MS = 2500; // Chrome carica le voci dopo, e Safari a volte non manda voiceschanged
	var RATES = { slow: 0.85, normal: 1, fast: 1.25 };
	var GOOD_VOICES = /premium|enhanced|natural|neural|google|online|siri/i;
	// Voci "Eloquence" e novelty di macOS/iOS: robotiche, mai per un articolo.
	var ROBOTIC_VOICES = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy)\b/i;

	var END = '.!?…';
	var END_CJK = '。！？।';
	var CLOSE = '"»”’)\\]」』';
	var SENTENCE = new RegExp('[\\s\\S]*?(?:[' + END + ']+[' + CLOSE + ']*(?=\\s|$)|[' + END_CJK + ']+[' + CLOSE + ']*|$)', 'g');
	var CLAUSE = /[^,;:，、；：]+[,;:，、；：]*\s*/g;

	/** Una frase oltre il massimo: alle virgole, poi agli spazi, poi a lunghezza fissa (cinese, giapponese). */
	function split(sentence, max) {
		var out = [];
		var clauses = sentence.match(CLAUSE) || [sentence];
		for (var i = 0; i < clauses.length; i++) {
			var clause = clauses[i].trim();
			if (clause.length <= max) {
				if (clause) out.push(clause);
				continue;
			}
			var line = '';
			var words = clause.split(' ');
			for (var j = 0; j < words.length; j++) {
				var word = words[j];
				while (word.length > max) {
					if (line) { out.push(line); line = ''; }
					out.push(word.slice(0, max));
					word = word.slice(max);
				}
				if (line && (line + ' ' + word).length > max) {
					out.push(line);
					line = '';
				}
				line = line ? line + ' ' + word : word;
			}
			if (line) out.push(line);
		}
		return out;
	}

	/**
	 * Testo in pezzi da leggere uno alla volta: le frasi, unite finche' stanno
	 * sotto il massimo. Il punto fa fine frase solo se seguito da uno spazio:
	 * "GPT-6.5" o "3.000" restano interi.
	 */
	function pieces(text, max) {
		max = max || MAX_PIECE;
		var sentences = String(text || '').replace(/\s+/g, ' ').trim().match(SENTENCE) || [];
		var out = [];
		var current = '';
		function add(piece) {
			piece = piece.trim();
			if (!piece) return;
			if (current && (current + ' ' + piece).length > max) {
				out.push(current);
				current = '';
			}
			current = current ? current + ' ' + piece : piece;
		}
		for (var i = 0; i < sentences.length; i++) {
			var s = sentences[i].trim();
			if (!s) continue;
			if (s.length <= max) {
				add(s);
			} else {
				var parts = split(s, max);
				for (var k = 0; k < parts.length; k++) add(parts[k]);
			}
		}
		if (current) out.push(current);
		return out;
	}

	/**
	 * La voce migliore per un tag BCP47 ("it-IT"), o null. Prima la stessa
	 * regione, poi le voci di qualita', poi la predefinita; le robotiche ultime.
	 */
	function pickVoice(voices, tag) {
		var want = String(tag || '').toLowerCase();
		var base = want.split('-')[0];
		var best = null;
		var bestScore = -Infinity;
		for (var i = 0; i < (voices || []).length; i++) {
			var v = voices[i];
			var lang = String(v.lang || '').toLowerCase().replace(/_/g, '-');
			if (lang !== base && lang.indexOf(base + '-') !== 0) continue;
			var score = (lang === want ? 4 : 0)
				+ (GOOD_VOICES.test(v.name || '') ? 2 : 0)
				+ (v['default'] ? 1 : 0)
				- (ROBOTIC_VOICES.test(v.name || '') ? 8 : 0);
			if (score > bestScore) {
				best = v;
				bestScore = score;
			}
		}
		return best;
	}

	/** Velocita' dalla preferenza del pannello accessibilita'. */
	function rateFor(pref) {
		return RATES[pref] || 1;
	}

	if (typeof module === 'object' && module.exports) {
		module.exports = { pieces: pieces, pickVoice: pickVoice, rateFor: rateFor };
	}
	if (typeof document === 'undefined') return;

	var synth = window.speechSynthesis;
	var Utterance = window.SpeechSynthesisUtterance;

	function widgets() {
		return document.querySelectorAll('[data-pp-listen]');
	}

	if (!synth || typeof Utterance !== 'function') {
		var all = widgets();
		for (var w = 0; w < all.length; w++) all[w].classList.add('pp-listen--off');
		return;
	}

	var voicesFinal = false;

	/** Mostra i pulsanti che hanno una voce, toglie gli altri quando l'attesa e' finita. */
	function decide() {
		var voices = synth.getVoices();
		var list = widgets();
		for (var i = 0; i < list.length; i++) {
			var el = list[i];
			if (el.classList.contains('pp-listen--on') || el.classList.contains('pp-listen--off')) continue;
			var voice = pickVoice(voices, el.getAttribute('data-lang'));
			if (voice) {
				el.classList.add('pp-listen--on');
			} else if (voicesFinal) {
				el.classList.add('pp-listen--off');
			}
		}
	}

	decide();
	if (synth.addEventListener) synth.addEventListener('voiceschanged', decide);
	setTimeout(function () {
		voicesFinal = true;
		decide();
	}, VOICE_WAIT_MS);

	var host = document.getElementById('pp-infinite');
	if (host && 'MutationObserver' in window) {
		new MutationObserver(decide).observe(host, { childList: true, subtree: true });
	}

	// Lettura in corso: un solo widget alla volta.
	var cur = null;

	function speechPref() {
		try {
			var p = JSON.parse(localStorage.getItem('pp-a11y') || '{}');
			return p && p.speech;
		} catch (e) {
			return '';
		}
	}

	function render(el, status, announce) {
		var btn = el.querySelector('.pp-listen-btn');
		var lbl = el.querySelector('.pp-listen-lbl');
		var stop = el.querySelector('.pp-listen-stop');
		var live = el.querySelector('.pp-listen-live');
		// Lo stop sparisce mentre ha il focus: va letto prima di nasconderlo.
		var stopHadFocus = stop && document.activeElement === stop;
		el.classList.toggle('is-playing', status === 'playing');
		el.classList.toggle('is-paused', status === 'paused');
		if (lbl) {
			lbl.textContent = el.getAttribute(status === 'playing' ? 'data-l-pause'
				: (status === 'paused' ? 'data-l-resume' : 'data-l-start'));
		}
		if (stop) stop.hidden = status === 'idle';
		if (live && announce) live.textContent = el.getAttribute(announce) || '';
		if (status === 'idle' && btn && stopHadFocus) btn.focus();
	}

	function speak(fresh) {
		if (!cur) return;
		if (cur.index >= cur.queue.length) {
			finish();
			return;
		}
		var run = ++cur.run;
		var state = cur;
		var u = new Utterance(state.queue[state.index]);
		var voice = pickVoice(synth.getVoices(), state.el.getAttribute('data-lang'));
		if (voice) u.voice = voice;
		u.lang = voice ? voice.lang : state.el.getAttribute('data-lang');
		u.rate = rateFor(speechPref());
		u.onend = function () {
			// Gli "end" di una lettura cancellata arrivano dopo: non devono far avanzare quella nuova.
			if (cur === state && run === state.run && state.status === 'playing') {
				state.index++;
				speak();
			}
		};
		u.onerror = function (ev) {
			if (cur === state && run === state.run && ['interrupted', 'canceled'].indexOf(ev && ev.error) === -1) {
				finish();
			}
		};
		// Riferimento tenuto vivo: in Chrome un'utterance raccolta dal GC non manda piu' onend.
		state.utterance = u;
		if (state.status !== 'playing') {
			state.status = 'playing';
			render(state.el, 'playing', 'data-l-playing');
		}
		// Una lettura rimasta appesa (altra scheda, errore) bloccherebbe la coda:
		// si pulisce solo all'avvio. In Safari cancel() e' asincrono e, chiamato tra
		// un pezzo e l'altro, cancella anche il pezzo appena accodato: si sentiva
		// solo il primo, cioe' il titolo.
		if (fresh && (synth.speaking || synth.pending)) synth.cancel();
		synth.speak(u);
	}

	function start(el) {
		var text = '';
		try {
			text = JSON.parse((el.querySelector('.pp-listen-text') || {}).textContent || '""');
		} catch (e) {}
		var queue = pieces(text);
		if (!queue.length) return;
		cur = { el: el, queue: queue, index: 0, run: 0, status: 'idle', utterance: null };
		speak(true);
	}

	function pause() {
		if (!cur) return;
		cur.run++;
		cur.status = 'paused';
		synth.cancel();
		render(cur.el, 'paused', 'data-l-paused');
	}

	function finish() {
		if (!cur) return;
		var el = cur.el;
		cur.run++;
		cur = null;
		synth.cancel();
		render(el, 'idle', 'data-l-done');
	}

	document.addEventListener('click', function (ev) {
		var target = ev.target && ev.target.closest ? ev.target : null;
		if (!target) return;
		var btn = target.closest('.pp-listen-btn');
		var stop = target.closest('.pp-listen-stop');
		if (!btn && !stop) return;
		var el = (btn || stop).closest('[data-pp-listen]');
		if (!el) return;

		if (stop) {
			if (cur && cur.el === el) finish();
			return;
		}
		if (cur && cur.el !== el) finish();
		if (!cur) {
			start(el);
		} else if (cur.status === 'playing') {
			pause();
		} else {
			speak();
		}
	});

	// Nessuna lettura che continui su un'altra pagina.
	window.addEventListener('pagehide', function () {
		if (cur) finish();
	});
})();
