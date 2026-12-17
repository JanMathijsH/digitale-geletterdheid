// search bar
function bannerSearchToggle() {

    let searchToggler = document.getElementById("navbar-search");
    let searchWrapper = document.getElementById("banner-search");
    let searchInput = document.getElementById("s");
  
    if(searchToggler && searchWrapper && searchInput) {
        searchToggler.onclick = function(e) {
            if (searchWrapper.classList && searchWrapper.classList.contains('show')) {
                searchWrapper.classList.remove('show');
                searchToggler.classList.remove('show');
            } else {
                // console.log(window.scrollY);
                searchWrapper.classList.add('show');
                searchToggler.classList.add('show');
                searchInput.focus();
                
            }
        }
        searchWrapper.addEventListener("focusout", function(e) {
            // Only hide if focus moved outside the search wrapper
            if (!searchWrapper.contains(e.relatedTarget)) {
                searchWrapper.classList.remove('show');
            }
        })
    
    }
   

}; // on-ready

if (document.readyState !== "loading") {
bannerSearchToggle(); // Or setTimeout(bannerSearchToggle, 0); if you want it consistently async
} else {
document.addEventListener("DOMContentLoaded", bannerSearchToggle);
}