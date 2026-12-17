/**
* Sets up pagination for elements with the specified class within a container
* @param {HTMLElement} container - The container element that holds the items to paginate
* @param {number} itemsPerPage - Number of items to display per page
* @param {string} itemSelector - Selector for items to paginate (default: 'article')
* @param {Boolean} showPageNumbers - Selector for showing the pagenumbers
* @param {number} maxVisiblePages - Maximum number of page numbers to display (only applies when showPageNumbers is true)
*/
function setupPagination(container, itemsPerPage = 5, itemSelector = 'article', showPageNumbers = false, maxVisiblePages = 7) {
    // Generate a unique ID for this pagination instance
    const paginationId = 'pagination-' + Math.random().toString(36).substr(2, 9);

    // Get all items within the container
    const items = container.querySelectorAll(itemSelector);
    const totalItems = items.length;
    
    // Calculate total pages needed
    const totalPages = Math.ceil(totalItems / itemsPerPage);
    
    // Initialize current page
    let currentPage = 1;
    
    // Create pagination controls container
    const paginationContainer = document.createElement('div');
    paginationContainer.className = `pagination-controls ${paginationId}`;

    // Insert after the container
    container.after(paginationContainer);
    
    // Function to create pagination buttons
    function createPaginationControls() {
        paginationContainer.innerHTML = '';
        
        // Helper function to create page buttons
        function createPageButton(pageNum) {
            const pageButton = document.createElement('button');
            pageButton.textContent = pageNum;
            pageButton.addEventListener('click', () => goToPage(pageNum));
            
            // Highlight current page
            if (pageNum === currentPage) {
                pageButton.classList.add('active');
            } else {
                pageButton.classList.remove('active');
            }
            
            paginationContainer.appendChild(pageButton);
        }
        
        // Create previous button
        const prevButton = document.createElement('button');
        prevButton.innerHTML = '&laquo; Previous';
        prevButton.disabled = currentPage === 1; // Initially disabled on page 1
        prevButton.addEventListener('click', () => {
            if (currentPage > 1) {
                goToPage(currentPage - 1);
            }
        });
        paginationContainer.appendChild(prevButton);
        
        // Create page number buttons if showPageNumbers is true
        if (showPageNumbers) {
            if (totalPages <= maxVisiblePages) {
                // If total pages is less than max visible pages, show all pages
                for (let i = 1; i <= totalPages; i++) {
                    createPageButton(i);
                }
            } else {
                // Always show first page
                createPageButton(1);
                
                // Calculate range to display
                // We need to show maxVisiblePages - 2 pages between first and last page
                const middlePagesToShow = maxVisiblePages - 2;
                const offset = Math.floor(middlePagesToShow / 2);

                // Initial calculation to ensure current page is in the middle when possible
                let startPage = Math.max(2, currentPage - offset);
                let endPage = Math.min(totalPages - 1, startPage + middlePagesToShow - 1);

                // Adjust if we don't have enough pages at the end
                if (endPage > totalPages - 1) {
                    endPage = totalPages - 1;
                    startPage = Math.max(2, endPage - middlePagesToShow + 1);
                }

                // Re-adjust start if we need to show more pages
                if (endPage - startPage + 1 < middlePagesToShow && startPage > 2) {
                    startPage = Math.max(2, totalPages - 1 - middlePagesToShow + 1);
                }
                
                // Add ellipsis after first page if needed
                if (startPage > 2) {
                    const ellipsis = document.createElement('span');
                    ellipsis.textContent = '...';
                    ellipsis.className = 'ellipsis';
                    ellipsis.style.margin = '0 5px';
                    ellipsis.style.display = 'inline-block';
                    paginationContainer.appendChild(ellipsis);
                }
                
                // Add middle pages
                for (let i = startPage; i <= endPage; i++) {
                    createPageButton(i);
                }
                
                // Add ellipsis before last page if needed
                if (endPage < totalPages - 1) {
                    const ellipsis = document.createElement('span');
                    ellipsis.textContent = '...';
                    ellipsis.className = 'ellipsis';
                    ellipsis.style.margin = '0 5px';
                    ellipsis.style.display = 'inline-block';
                    paginationContainer.appendChild(ellipsis);
                }
                
                // Always show last page
                createPageButton(totalPages);
            }
        }
        
        // Create next button
        const nextButton = document.createElement('button');
        nextButton.innerHTML = 'Next &raquo;';
        nextButton.disabled = currentPage === totalPages; // Disable if only one page
        nextButton.addEventListener('click', () => {
            if (currentPage < totalPages) {
                goToPage(currentPage + 1);
            }
        });
        paginationContainer.appendChild(nextButton);
    }
    
    // Function to show items for a specific page
    function showItemsForPage(page) {
        const startIndex = (page - 1) * itemsPerPage;
        const endIndex = startIndex + itemsPerPage;
        
        // Hide all items first
        items.forEach((item, index) => {
            if (index >= startIndex && index < endIndex) {
                item.style.display = 'block'; // Show items for current page
            } else {
                item.style.display = 'none'; // Hide other items
            }
        });
    }
    
    // Function to navigate to a specific page
    function goToPage(page) {
        currentPage = page;
        showItemsForPage(currentPage);
        updatePaginationUI();
    }
    
    // Function to update the pagination UI
    function updatePaginationUI() {
        // Update the active state of page buttons
        const pageButtons = paginationContainer.querySelectorAll('button');
        
        // Only update page number buttons if showPageNumbers is true
        if (showPageNumbers) {
            // Need to recreate controls to ensure current page is visible
            createPaginationControls();
        } else {
            // Update previous button state
            pageButtons[0].disabled = currentPage === 1;
            
            // Update next button state
            pageButtons[pageButtons.length - 1].disabled = currentPage === totalPages;
        }
    }
    
    
    // Initialize pagination
    createPaginationControls();
    showItemsForPage(currentPage);
    
    
    // Return functions for external control
    return {
        goToPage,
        getCurrentPage: () => currentPage,
        getTotalPages: () => totalPages
    };
}

// Example usage:
document.addEventListener('DOMContentLoaded', () => {
    // First pagination instance
    const container1 = document.querySelector('#wrapper-learning_activity');
    if (container1) {
        const pagination1 = setupPagination(container1, 5, '.list-item', false, 7);
    }
    
    // Second pagination instance
    // Second pagination instance
    const container2 = document.querySelector('#wrapper-project');
    if (container2) {
        const pagination2 = setupPagination(container2, 5, '.list-item', false, 4);
    }
     // Second pagination instance
     const container3 = document.querySelector('#wrapper-knowledge-sharing');
    if (container3) {
        const pagination3 = setupPagination(container3, 5, '.list-item', false, 7);
    }

      // Second pagination instance
    const container4 = document.querySelector('#wrapper-tool');
    if (container4) {
        const pagination4 = setupPagination(container4, 5, '.list-item', false, 7);
    }
});

