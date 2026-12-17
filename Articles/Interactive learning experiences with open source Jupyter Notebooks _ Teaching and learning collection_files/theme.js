jQuery(document).ready(function() {

	(function($) {
		
    // admin bar
		$('body').css('padding-top', $('.header-inner').outerHeight() + 'px')

    // detect scroll top or down
    if ($('.smart-scroll').length > 0) { // check if element exists
      var last_scroll_top = 0;
      $(window).on('scroll', function() {
        scroll_top = $(this).scrollTop();
        if (last_scroll_top = 0) {

        } else if (scroll_top > 10) {
          $('.smart-scroll').removeClass('scroll-top');
        } else {
          $('.smart-scroll').addClass('scroll-top');
        }

        if(scroll_top > last_scroll_top) {
          $('.smart-scroll').removeClass('scrolled-up').addClass('scrolled-down');
        } else if (scroll_top < last_scroll_top) {
          $('.smart-scroll').removeClass('scrolled-down').addClass('scrolled-up');
        }
        last_scroll_top = scroll_top;
      });
    }

    //toggle menu-open class
    $('.hamburger__button').on('click', function() {
      $('body').toggleClass('menu-open');
    } );

    // sidebar menu accordion menu
    $('.widget li.menu-item-has-children > a[href="#"]').on('click', function(e) {
        e.preventDefault();
        $(this).next('.sub-menu').slideToggle('fast');
        $(this).parent('li').siblings().find('.sub-menu').slideUp('fast');
    });

    // hack to remove span in menu language switcher, the span prevents the dropdown from working (??)
    $('span.wpml-ls-native').contents().unwrap();

    
    
      // $(function () { // wait for document ready
      //   // init
      //   var controller = new ScrollMagic.Controller({
      //     globalSceneOptions: {
      //       triggerHook: 'onLeave',
      //       duration: "200%" // this works just fine with duration 0 as well
      //       // However with large numbers (>20) of pinned sections display errors can occur so every section should be unpinned once it's covered by the next section.
      //       // Normally 100% would work for this, but here 200% is used, as Panel 3 is shown for more than 100% of scrollheight due to the pause.
      //     }
      //   });
    
      //   // get all slides
      //   var slides = document.querySelectorAll(".wp-block-cover");
    
      //   // create scene for every slide
      //   for (var i=0; i<slides.length; i++) {
      //     new ScrollMagic.Scene({
      //         triggerElement: slides[i]
      //       })
      //       .setPin(slides[i], {pushFollowers: false})
      //      // .addIndicators() // add indicators (requires plugin)
      //       .addTo(controller);
      //   }
      // });
	

	})(jQuery);

	

});


// init simpleParallax

document.addEventListener("DOMContentLoaded", function() {

  //  // init controller
  // var controller = new ScrollMagic.Controller();

  // // build scenes
  // var revealElements = document.getElementsByClassName("wp-block-column");
  // for (var i=0; i<revealElements.length; i++) { // create a scene for each element
  //   new ScrollMagic.Scene({
  //     triggerElement: revealElements[i], // y value not modified, so we can use element as trigger as well
  //     offset: 50,												 // start a little later
  //     triggerHook: 0.9,
  //   })
  //   .setClassToggle(revealElements[i], "visible") // add class toggle
  //   //.addIndicators({name: "digit " + (i+1) }) // add indicators (requires plugin)
  //   .addTo(controller);
  // }


  // // init controller
  // var controller = new ScrollMagic.Controller();

  

  // new ScrollMagic.Scene({
  //   triggerElement: "#content",
  //   triggerHook: 0.9, // show, when scrolled 10% into view
  //   duration: "70%", // hide 10% before exiting view (80% + 10% from bottom)
  //   offset: 20 // move trigger to center of element
  // })
  // .setClassToggle(".parallax .wp-block-column:nth-of-type(1)", "hidden") // add class to reveal
  // //.addIndicators() // add indicators (requires plugin)
  // .addTo(controller);

  // new ScrollMagic.Scene({
  //   triggerElement: "#content",
  //   triggerHook: 0.9, // show, when scrolled 10% into view
  //   duration: "80%", // hide 10% before exiting view (80% + 10% from bottom)
  //   offset: 0 // move trigger to center of element
  // })
  // .setClassToggle(".parallax .wp-block-column:nth-of-type(2)", "hidden") // add class to reveal
  // //.addIndicators() // add indicators (requires plugin)
  // .addTo(controller);
  // new ScrollMagic.Scene({
  //   triggerElement: "#content",
  //   triggerHook: 0.9, // show, when scrolled 10% into view
  //   duration: "90%", // hide 10% before exiting view (80% + 10% from bottom)
  //   offset: 0 // move trigger to center of element
  // })
  // .setClassToggle(".parallax .wp-block-column:nth-of-type(3)", "hidden") // add class to reveal
  // //.addIndicators() // add indicators (requires plugin)
  // .addTo(controller);

  // // // create a scene
  // new ScrollMagic.Scene({
  //   triggerElement: "#content",
  //   triggerHook: 0.9, // show, when scrolled 10% into view
  //   duration: "80%", // hide 10% before exiting view (80% + 10% from bottom)
  //   offset: 0 // move trigger to center of element
  // })
  // .setClassToggle(".parallax", "hidden") // add class to reveal
  // //.addIndicators() // add indicators (requires plugin)
  // .addTo(controller);
  
  // var controller2 = new ScrollMagic.Controller({globalSceneOptions: {triggerHook: "onEnter", duration: "200%"}});

  // new ScrollMagic.Scene({triggerElement: ".parallax-cover"})
	// 				.setTween(".parallax-cover > img", {y: "80%", ease: Linear.easeNone})
	// 				//.addIndicators()
	// 				.addTo(controller2);

})


function EmailUnobsfuscate() {
	
	// find all links in HTML
	var link = document.getElementsByTagName && document.getElementsByTagName("a");
	var email, e;
	
	// examine all links
	for (e = 0; link && e < link.length; e++) {
	
		// does the link have use a class named "email"
		if ((" "+link[e].className+" ").indexOf(" email ") >= 0) {
		
			// get the obfuscated email address
			email = link[e].firstChild.nodeValue.toLowerCase() || "";
			
			// transform into real email address
			email = email.replace(/dot/ig, ".");
			email = email.replace(/(at)/ig, "@");
			email = email.replace(/s/g, "");
			
			// is email valid?
			if (/^[^@]+@[a-z0-9]+([_.-]{0,1}[a-z0-9]+)*([.]{1}[a-z0-9]+)+$/.test(email)) {
			
				// change into a real mailto link
				link[e].href = "mailto:" + email;
				link[e].firstChild.nodeValue = email;
		
			}
		}
	}
}

window.onload = EmailUnobsfuscate;
