void function(){

	/**
	 * # iframe.js
	 * This script will handshake with iframes and communicate their heights back and forth.
	 * This script is intended to be used inside and outside the iframe to synchronise them. It will dispatch two events to the iframe:
	 * - `EVENT_RESPOND_HEIGHT`
	 * - `EVENT_RESPOND_HANDSHAKE`
	 */

	/**
	 * @typedef {Object} ValleyIframeEvent
	 * @property {MESSAGE_IDENTIFIER} type
	 * @property {EVENT_REQUEST_HEIGHT|EVENT_RESPOND_HEIGHT|EVENT_REQUEST_HANDSHAKE|EVENT_RESPOND_HANDSHAKE} event
	 * @property {string} id
	 * @property {string} data
	 */

	function log( ...data ){

		// LocalStorage check fails in some cases on Android ('not allowed')
		// Dont log
		try {

			if( localStorage.getItem( 'valley-debug' ) ){

				if( typeof data[0] === 'string' ){

					console.log( `%c ${data[0]}`, `color: white; background: red;`, ...data.slice(1) );

				} else {

					console.log( ...data );

				}

			}

		} catch(e){}

	}
	function getId( iframe ){

		let keys = Object.keys( ID_IFRAME_MAP );
		let key = keys.find(key => ID_IFRAME_MAP[key] === iframe);

		if( !key ){

			let newKey = `valley-${Math.random().toString(16).slice(2)}`;

			while( keys.includes( newKey ) ) newKey = `valley-${Math.random().toString(16).slice(2)}`

			key = newKey;

		}
		
		ID_IFRAME_MAP[key] = iframe;

		return key;
		
	}
	function getHeight(){

		return [...document.body.children].map(v => v.getBoundingClientRect()).reduce((max, bb) => {

			return Math.max( bb.top + bb.height, max );

		}, 0);

	}
	function respondMessage( /** @type {ValleyIframeEvent} */ event ){

		if( ENCLOSING_IFRAME_REFERENCE && ENCLOSING_IFRAME_MESSAGE_ID ){

			event.id = ENCLOSING_IFRAME_MESSAGE_ID;
			event.type = MESSAGE_IDENTIFIER;

			ENCLOSING_IFRAME_REFERENCE.postMessage( event, '*' );

		}

	}
	function requestMessage( /** @type {HTMLIFrameElement} */ iframe, /** @type {ValleyIframeEvent} */  event ){

		event.id = getId( iframe );
		event.type = MESSAGE_IDENTIFIER;

		iframe.contentWindow && iframe.contentWindow.postMessage( event, "*" );

	}
	function onMessage( /** @type {MessageEvent} */ messageEvent ){

		/** @type {ValleyIframeEvent} */
		const eventData = messageEvent.data;
		const { type, event, id, data } = eventData;
		
		if( type === MESSAGE_IDENTIFIER ){

			switch( event ){
				case EVENT_REQUEST_HANDSHAKE: {

					ENCLOSING_IFRAME_MESSAGE_ID = id;
					ENCLOSING_IFRAME_REFERENCE = messageEvent.source;

					respondMessage({ event: EVENT_RESPOND_HANDSHAKE, data: { height: getHeight() } });
					
				} break;
				case EVENT_REQUEST_HEIGHT: {

					respondMessage({ event: EVENT_RESPOND_HEIGHT, data: { height: getHeight() } });

				} break;
				case EVENT_RESPOND_HANDSHAKE:
				case EVENT_RESPOND_HEIGHT: {

					if( ID_IFRAME_MAP[id] && data && data.height ){

						ID_IFRAME_MAP[id].style.height = `${Math.floor(data.height)}px`;
						
					}

					if( ID_IFRAME_MAP[id] ){
					
						ID_IFRAME_MAP[id].dispatchEvent( new CustomEvent( event, { detail: data }) );

					}

				} break;
			}

		}
		
	}
	function onMutation( /** @type {MutationRecord[]} */ entries ){

		for( const entry of entries ) for( const target of entry.addedNodes ){

			if( target.nodeType !== 1 ) return;

			if( target.matches( MESSAGE_IDENTIFIER ) ){
		
				connectToIframe( target );

			}

			if( target.matches( 'body > *' ) ){

				resetResizeObserverListenersOnBody();

			}

		}

	}
	function onResize(){

		const height = getHeight();
		
		respondMessage({ event: EVENT_RESPOND_HEIGHT, data: { height } });

	}
	function resetResizeObserverListenersOnBody(){

		resizeObserver.disconnect();

		document.querySelectorAll( 'body > *' ).forEach(node => {

			const lowercaseTag = node.tagName.toLowerCase();

			if( [ 'link', 'script', 'style' ].includes( lowercaseTag ) ) return;

			resizeObserver.observe( node )

			if( !RESIZING_OBJECTS.has( node ) ){

				RESIZING_OBJECTS.add( node );
				log( `Resize Tracking: body > ${lowercaseTag}` );

			}
		
		});

		onResize();

	}

	async function connectToIframe( /** @type {HTMLIFrameElement} */ iframe ){

		if( !INITIALISE.has( iframe ) ){

			INITIALISE.set( iframe, new Promise((resolve, reject) => {
				
				const id = getId( iframe );

				log( `Handshake Request: ${id}` );

				function onHandshakeRespondMessage( event ){

					/** @type {ValleyIframeEvent} */
					const data = event.data || {};

					if( data.type == MESSAGE_IDENTIFIER && data.event === EVENT_RESPOND_HANDSHAKE && data.id === id ){

						window.removeEventListener( 'message', onHandshakeRespondMessage );

						iframe.style.display = 'block';
						intervalSpeed = 0;
						clearInterval( interval );
						resolve( iframe );
						checkHeightSporadically( 100 );
						iframe.dataset.valleyId = id;

						log( `Handshake Complete: ${id}` );

					}

				}
				function handshakeTimeout(){

					requestMessage( iframe, { event: EVENT_REQUEST_HANDSHAKE } )

					if( !intervalSpeed || ++intervalCounter > 2_000 ){

						INITIALISE.delete( iframe );

						clearInterval( interval );
						reject( iframe );

					} else {

						intervalSpeed *= INTERVAL_SPEED_MULTIPLIER;
						interval = setTimeout( handshakeTimeout, intervalSpeed )

					}

				}
				function onLoadDispatch(){

					requestMessage( iframe, { event: EVENT_REQUEST_HEIGHT } );

				}
				function checkHeightSporadically( intervalSpeed ){

					intervalSpeed *= INTERVAL_SPEED_MULTIPLIER;

					setTimeout(() => {

						if( iframe.isConnected ){

							intervalSpeed *= INTERVAL_SPEED_MULTIPLIER;

							requestMessage( iframe, { event: EVENT_REQUEST_HEIGHT } );

							checkHeightSporadically( intervalSpeed );

						}

					}, intervalSpeed);

				}

				window.addEventListener( 'message', onHandshakeRespondMessage );
				iframe.addEventListener( 'load', onLoadDispatch );

				let intervalCounter = 0;
				let intervalSpeed = 10;
				let interval;
				
				interval = setTimeout( handshakeTimeout, intervalSpeed );

			}) );

		}

		INITIALISE.get( iframe ).then(() => {

			requestMessage( iframe, { event: EVENT_REQUEST_HEIGHT });

		});

		return INITIALISE.get( iframe );

	}

	function ready(){

		if( !document.body ) return;
		else ROOTS.add( document.body );

		mutationObserver.disconnect();
		
		window.addEventListener( 'message', onMessage );

		ROOTS.forEach(root => {

			if( ![ShadowRoot, Document, DocumentFragment, HTMLElement].find(v => root instanceof v) ){

				ROOTS.delete( root );
				return;
				
			}

			mutationObserver.observe( root, { childList: true, subtree: true });
			root.querySelectorAll( MESSAGE_IDENTIFIER ).forEach(iframe => connectToIframe( iframe ))

		});
		
		resetResizeObserverListenersOnBody();
		
		document.body.style.visibility = '';

	}

	const ROOTS = new Set;
	const ID_IFRAME_MAP = {};
	const MESSAGE_IDENTIFIER = 'iframe.valley';
	const INITIALISE = new WeakMap;

	const EVENT_REQUEST_HEIGHT = 'request::height';
	const EVENT_RESPOND_HEIGHT = 'respond::height';
	const EVENT_REQUEST_HANDSHAKE = 'request::handshake';
	const EVENT_RESPOND_HANDSHAKE = 'respond::handshake';

	const INTERVAL_SPEED_MULTIPLIER = 1.02;
	const RESIZING_OBJECTS = new WeakSet;

	const mutationObserver = new MutationObserver( onMutation );
	const resizeObserver = new ResizeObserver( onResize );

	let ENCLOSING_IFRAME_REFERENCE;
	let ENCLOSING_IFRAME_MESSAGE_ID;

	window.addEventListener( 'DOMContentLoaded', ready );
	ready();

	window.graphicValley = window.graphicValley || {};
	window.graphicValley.iframeHelper = window.graphicValley.iframeHelper || {};

	const GViFrameHelper = {
		addRoot: root => { ROOTS.add( root ), ready() },
		removeRoot: root => { ROOTS.delete( root ), ready() },
		clearRoots: () => { ROOTS.clear(), ready() },
		whenComplete: iframe => new Promise((resolve, reject) => {

			if( iframe.dataset.valleyId ) resolve( iframe );
			else iframe.addEventListener( EVENT_RESPOND_HANDSHAKE, () => resolve( iframe ));

		}),
		connect: iframe => connectToIframe( iframe ),
		EVENT_REQUEST_HANDSHAKE,
		EVENT_REQUEST_HEIGHT,
		EVENT_RESPOND_HANDSHAKE,
		EVENT_RESPOND_HEIGHT
	};

	/** @typedef {GViFrameHelper} GViFrameHelperObject */

	Object.assign( window.graphicValley.iframeHelper, GViFrameHelper );

}();
