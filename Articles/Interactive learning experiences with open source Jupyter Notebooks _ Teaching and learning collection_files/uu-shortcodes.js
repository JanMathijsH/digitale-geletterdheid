jQuery(document).ready(function() {

	/* ------------------------------------------------------------------------ *
	 * Inline footnotes
	 * ------------------------------------------------------------------------ */
    jQuery( ".uu-inline-footnote-content" ).toggle();
    jQuery( ".uu-inline-footnote-title" ).click(function() {
    	var id = jQuery(this).attr('data-id');
    	var content = "uu-fn-content-" + id;
    	jQuery("." + content).slideToggle(500);
    	jQuery(this).toggleClass( "footnote-visible" );
    });

});