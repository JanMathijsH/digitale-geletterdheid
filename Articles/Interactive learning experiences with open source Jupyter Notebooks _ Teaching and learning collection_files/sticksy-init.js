jQuery(document).ready(function() {

    // add class "sticky" to a widget to activate sticksy.js
    (function($) {
      let spacing;
      if ($('.fixed-header').length > 0) {
        spacing = 170;
      } else {
        spacing = 80;
      }
      if ($('aside .sticky').length > 0) {
         
          $('aside .sticky').closest('.widget').addClass('sticky-widget');
          Sticksy.initializeAll('.sticky-widget', { topSpacing: spacing });

      } else if($('aside .sticky-widget').length > 0) {

          Sticksy.initializeAll('.sticky-widget', { topSpacing: spacing });

      }
      

    })(jQuery);

    // make links to anchors animate
    // (function($) {
    //     $('a[href*=#]:not([href=#])').click(function() {
    //       if (location.pathname.replace(/^\//,'') == this.pathname.replace(/^\//,'') && location.hostname == this.hostname) {
    //         var target = $(this.hash);
    //         target = target.length ? target : $('[name=' + this.hash.slice(1) +']');
    //         if (target.length) {
    //           $('html,body').animate({
    //             scrollTop: target.offset().top
    //           }, 500);
    //           return false;
    //         }
    //       }
    //     });
    //   })(jQuery);

});