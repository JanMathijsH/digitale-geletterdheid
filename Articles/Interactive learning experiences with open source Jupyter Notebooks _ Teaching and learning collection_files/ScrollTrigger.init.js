document.addEventListener("DOMContentLoaded", function() {

   //const container = document.querySelector("#test");
    let parallaxColumns = document.querySelectorAll('.wp-block-column');
   
    // for(let i=0; i < parallaxColumns.length; i++) {
    //     console.log(parallaxColumns[i] + ' - ');
    //     gsap.to(parallaxColumns[i], {
    //         opacity: 1,
    //         y: 20,
    //         duration: 0.8,
    //         stagger: {
    //             each: 1.5, 
    //         },
    //         ease: "power2.out",
    //         scrollTrigger: {
    //             trigger: parallaxColumns[i], // start the animation when ".box" enters the viewport (once)
    //             scrub: true,
                
    //         },
    //     });

    // }

    // gsap.from('.parallax > .wp-block-column', {
    //     y: 100,
    //     opacity: 1,
    //     stagger: {
    //         // wrap advanced options in an object
    //         each: 0.1,
    //         from: 'center',
    //         // grid: 'auto',
    //         ease: 'power2.inOut',
    //         //repeat: -1 // Repeats immediately, not waiting for the other staggered animations to finish
    //     },
    //     scrub: true
    // });
    


    // const tl = gsap.timeline({
    //     scrollTrigger: ".parallax", // start the timeline animation when ".parallax" enters the viewport (once)
    //     scrub: true,
    //     // start: "top bottom",
    // });
    // tl.fromTo(".parallax .wp-block-column:first-of-type img ", { duration: 3, opacity: 1, scale: 1 });
    // tl.fromTo(".parallax .wp-block-column:last-of-type img", { duration: 5, opacity: 1, scale: 1 });

})

