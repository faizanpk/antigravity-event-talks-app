/**
 * BigQuery Release Pulse - Interactive Frontend Client
 * Handles data fetching, filtering, timeline rendering, full detail previews,
 * bookmarking (localStorage), sharing, search text highlighting, and exports.
 */

document.addEventListener('DOMContentLoaded', () => {
    // --- Application State ---
    let allReleases = [];
    let filteredReleases = [];
    let activeCategories = new Set();
    let favoriteIds = new Set(JSON.parse(localStorage.getItem('bq_release_bookmarks') || '[]'));
    let readIds = new Set(JSON.parse(localStorage.getItem('bq_release_read') || '[]'));
    
    let selectedId = null;
    let sortOrder = 'desc'; // 'desc' = newest first, 'asc' = oldest first
    let showFavoritesOnly = false;
    
    // --- DOM Elements ---
    const timelineContainer = document.getElementById('timeline-container');
    const timelineItems = document.getElementById('timeline-items');
    const timelineLoader = document.getElementById('timeline-loader');
    const timelineEmpty = document.getElementById('timeline-empty');
    const categoryContainer = document.getElementById('category-filters-container');
    
    const searchInput = document.getElementById('search-input');
    const clearSearchBtn = document.getElementById('clear-search');
    const startDateInput = document.getElementById('start-date');
    const endDateInput = document.getElementById('end-date');
    const resetDatesBtn = document.getElementById('reset-dates');
    
    const favoritesToggleBtn = document.getElementById('favorites-toggle');
    const favoritesCountBadge = document.getElementById('favorites-count');
    
    const sortDescBtn = document.getElementById('sort-desc');
    const sortAscBtn = document.getElementById('sort-asc');
    
    const refreshBtn = document.getElementById('refresh-btn');
    const themeToggleBtn = document.getElementById('theme-toggle');
    const lastUpdatedTime = document.getElementById('last-updated-time');
    const feedInfo = document.getElementById('feed-info');
    
    const statFeatures = document.getElementById('stat-features');
    const statAnnouncements = document.getElementById('stat-announcements');
    const statIssues = document.getElementById('stat-issues');
    const statTotal = document.getElementById('stat-total');
    const resultsCount = document.getElementById('results-count');
    const clearFiltersBtn = document.getElementById('clear-filters-btn');
    const markAllReadBtn = document.getElementById('mark-all-read-btn');
    
    // Detail Panel Elements
    const detailCard = document.getElementById('detail-card');
    const detailPlaceholder = document.getElementById('detail-placeholder');
    const detailActiveView = document.getElementById('detail-active-view');
    const detailCategoryBadge = document.getElementById('detail-category-badge');
    const detailPubDate = document.getElementById('detail-pub-date');
    const detailStarBtn = document.getElementById('detail-star-btn');
    const detailShareBtn = document.getElementById('detail-share-btn');
    const detailOfficialLink = document.getElementById('detail-official-link');
    const detailContent = document.getElementById('detail-content');
    const detailItemId = document.getElementById('detail-item-id');
    const detailCopyTextBtn = document.getElementById('detail-copy-text-btn');
    
    const exportJsonBtn = document.getElementById('export-json');
    const exportCsvBtn = document.getElementById('export-csv');
    const toastContainer = document.getElementById('toast-container');

    // --- Keyboard Shortcut Helpers ---
    document.addEventListener('keydown', (e) => {
        // Ctrl + / focuses search input
        if (e.ctrlKey && e.key === '/') {
            e.preventDefault();
            searchInput.focus();
        }
    });

    // --- Toast Notifications ---
    function showToast(message, type = 'success') {
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        
        const icon = document.createElement('i');
        icon.className = type === 'success' 
            ? 'fa-solid fa-circle-check' 
            : 'fa-solid fa-circle-exclamation';
            
        const text = document.createElement('span');
        text.textContent = message;
        
        toast.appendChild(icon);
        toast.appendChild(text);
        toastContainer.appendChild(toast);
        
        // Remove toast after 3 seconds
        setTimeout(() => {
            toast.style.animation = 'toast-slide-in 0.2s reverse forwards';
            setTimeout(() => toast.remove(), 200);
        }, 3000);
    }

    // --- Utility: Strip HTML tags for text previews ---
    function stripHtml(html) {
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = html;
        return tempDiv.textContent || tempDiv.innerText || "";
    }

    // --- Utility: Escape HTML characters for rendering user inputs safely ---
    function escapeHtml(text) {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    // --- Read/Unread State Management ---
    function markAsRead(id) {
        if (!id || readIds.has(id)) return;
        readIds.add(id);
        localStorage.setItem('bq_release_read', JSON.stringify([...readIds]));
        const card = document.getElementById(`card-${id}`);
        if (card) {
            const dot = card.querySelector('.unread-dot');
            if (dot) dot.remove();
        }
    }

    // --- Utility: Helper to escape RegEx characters ---
    function escapeRegExp(string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // --- DOM Highlight utility ---
    function highlightDOM(element, term) {
        if (!term) return;
        const normalizedTerm = term.trim();
        if (normalizedTerm.length < 2) return;
        
        const regex = new RegExp(`(${escapeRegExp(normalizedTerm)})`, 'gi');
        
        function traverse(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                const text = node.nodeValue;
                if (regex.test(text)) {
                    const span = document.createElement('span');
                    span.innerHTML = text.replace(regex, '<mark class="highlight">$1</mark>');
                    node.parentNode.replaceChild(span, node);
                }
            } else if (
                node.nodeType === Node.ELEMENT_NODE && 
                node.tagName !== 'MARK' && 
                node.tagName !== 'A' && 
                node.tagName !== 'SCRIPT' && 
                node.tagName !== 'STYLE'
            ) {
                // We convert childNodes to an array to iterate safely during replacement
                const children = Array.from(node.childNodes);
                for (let child of children) {
                    traverse(child);
                }
            }
        }
        traverse(element);
    }

    // --- Favorite Storage Management ---
    function toggleFavorite(id) {
        if (favoriteIds.has(id)) {
            favoriteIds.delete(id);
            showToast('Bookmark removed', 'info');
        } else {
            favoriteIds.add(id);
            showToast('Bookmark saved!', 'success');
        }
        localStorage.setItem('bq_release_bookmarks', JSON.stringify([...favoriteIds]));
        updateFavoritesBadge();
        
        // Re-render
        renderTimeline();
        
        // If we are currently showing favorites only and we unstarred the selected item, deselect it
        if (showFavoritesOnly && !favoriteIds.has(id) && selectedId === id) {
            selectRelease(null);
        } else {
            updateDetailCardState();
        }
    }

    function updateFavoritesBadge() {
        favoritesCountBadge.textContent = favoriteIds.size;
    }

    // --- Dynamic Statistics Calculations ---
    function calculateStatistics() {
        let features = 0;
        let announcements = 0;
        let issues = 0;
        
        allReleases.forEach(item => {
            const cat = item.category.toLowerCase();
            if (cat.includes('feature')) features++;
            else if (cat.includes('announcement')) announcements++;
            else if (cat.includes('issue') || cat.includes('fixed') || cat.includes('bug')) issues++;
        });

        statFeatures.textContent = features;
        statAnnouncements.textContent = announcements;
        statIssues.textContent = issues;
        statTotal.textContent = allReleases.length;
    }

    // --- Category Colors Maps ---
    const categoryClassMap = {
        'feature': 'feature',
        'announcement': 'announcement',
        'issue': 'issue',
        'deprecated': 'deprecated',
        'changed': 'changed',
        'fixed': 'fixed',
        'general': 'general'
    };

    function getCategoryClass(category) {
        const cat = category.toLowerCase();
        for (const key in categoryClassMap) {
            if (cat.includes(key)) return categoryClassMap[key];
        }
        return 'general';
    }

    // --- Render Category Filter Interface ---
    function renderCategoryFilters() {
        // Collect distinct categories & counts
        const catCounts = {};
        allReleases.forEach(item => {
            catCounts[item.category] = (catCounts[item.category] || 0) + 1;
        });

        categoryContainer.innerHTML = '';
        
        Object.keys(catCounts).sort().forEach(category => {
            const count = catCounts[category];
            const pill = document.createElement('button');
            const isActive = activeCategories.has(category);
            
            pill.className = `category-pill ${isActive ? 'active' : ''}`;
            if (isActive) {
                const catClass = getCategoryClass(category);
                pill.classList.add(catClass);
            }
            
            pill.innerHTML = `
                <span>${category}</span>
                <span class="results-badge">${count}</span>
            `;
            
            pill.addEventListener('click', () => {
                if (activeCategories.has(category)) {
                    activeCategories.delete(category);
                    pill.className = 'category-pill';
                } else {
                    activeCategories.add(category);
                    const catClass = getCategoryClass(category);
                    pill.className = `category-pill active ${catClass}`;
                }
                applyFilters();
            });
            
            categoryContainer.appendChild(pill);
        });
    }

    // --- Select and Load Detail Card ---
    function selectRelease(id) {
        selectedId = id;
        
        // Remove active class from all other cards
        document.querySelectorAll('.release-card').forEach(card => {
            card.classList.remove('selected');
        });
        
        if (!id) {
            // No selection state
            detailPlaceholder.style.display = 'flex';
            detailActiveView.style.display = 'none';
            // Update URL hash
            if (window.location.hash) {
                history.pushState("", document.title, window.location.pathname + window.location.search);
            }
            return;
        }

        // Highlight selected card
        const cardElem = document.getElementById(`card-${id}`);
        if (cardElem) {
            cardElem.classList.add('selected');
            // If the card parent date group isn't marked active, mark it active
            document.querySelectorAll('.timeline-date-group').forEach(grp => grp.classList.remove('active'));
            const parentGroup = cardElem.closest('.timeline-date-group');
            if (parentGroup) parentGroup.classList.add('active');
        }

        const release = allReleases.find(item => item.id === id);
        if (!release) return;

        // Mark this update as read
        markAsRead(id);

        // Display Active View
        detailPlaceholder.style.display = 'none';
        detailActiveView.style.display = 'flex';
        
        // Render Meta
        detailCategoryBadge.className = `badge ${getCategoryClass(release.category)}`;
        detailCategoryBadge.textContent = release.category;
        detailPubDate.textContent = release.date;
        detailItemId.textContent = release.id;
        
        // Bind Actions
        updateDetailCardState();
        
        detailOfficialLink.href = release.link || 'https://docs.cloud.google.com/bigquery/docs/release-notes';
        
        // Inject HTML Content
        detailContent.innerHTML = release.content;
        
        // Apply Search Highlight inside Text Nodes
        const searchTerm = searchInput.value;
        if (searchTerm) {
            highlightDOM(detailContent, searchTerm);
        }

        // Update URL Hash to support Deep Linking
        window.location.hash = id;
    }

    function updateDetailCardState() {
        if (!selectedId) return;
        
        // Star Button state
        if (favoriteIds.has(selectedId)) {
            detailStarBtn.className = 'action-btn active-favorite';
            detailStarBtn.innerHTML = '<i class="fa-solid fa-star"></i>';
        } else {
            detailStarBtn.className = 'action-btn';
            detailStarBtn.innerHTML = '<i class="fa-regular fa-star"></i>';
        }
    }

    // Bind Detail Panel events once
    detailStarBtn.addEventListener('click', () => {
        if (selectedId) toggleFavorite(selectedId);
    });

    detailShareBtn.addEventListener('click', () => {
        if (!selectedId) return;
        const deepLink = `${window.location.origin}${window.location.pathname}#${selectedId}`;
        navigator.clipboard.writeText(deepLink)
            .then(() => showToast('Deep link copied to clipboard!', 'success'))
            .catch(() => showToast('Failed to copy link', 'error'));
    });

    detailCopyTextBtn.addEventListener('click', () => {
        if (!selectedId) return;
        const release = allReleases.find(item => item.id === selectedId);
        if (!release) return;
        
        const rawText = `[${release.date}] [${release.category}]\n\n${stripHtml(release.content)}\n\nRead more: ${release.link}`;
        navigator.clipboard.writeText(rawText)
            .then(() => showToast('Raw text copied to clipboard!', 'success'))
            .catch(() => showToast('Failed to copy text', 'error'));
    });

    // --- Timeline Rendering ---
    function renderTimeline() {
        timelineItems.innerHTML = '';
        
        const query = searchInput.value.trim();
        if (filteredReleases.length === 0) {
            timelineContainer.style.display = 'none';
            timelineEmpty.style.display = 'flex';
            if (query) {
                resultsCount.innerHTML = `0 results for <span class="search-term-highlight">"${escapeHtml(query)}"</span>`;
            } else {
                resultsCount.textContent = '0 items';
            }
            return;
        }

        timelineContainer.style.display = 'block';
        timelineEmpty.style.display = 'none';
        
        if (query) {
            resultsCount.innerHTML = `Showing ${filteredReleases.length} result${filteredReleases.length !== 1 ? 's' : ''} for <span class="search-term-highlight">"${escapeHtml(query)}"</span>`;
        } else {
            resultsCount.textContent = `${filteredReleases.length} item${filteredReleases.length !== 1 ? 's' : ''}`;
        }

        // Group filtered items by Date string (e.g. "June 16, 2026")
        const dateGroups = {};
        filteredReleases.forEach(item => {
            if (!dateGroups[item.date]) {
                dateGroups[item.date] = [];
            }
            dateGroups[item.date].push(item);
        });

        // Ensure dates are parsed properly for sorting groups
        const uniqueDates = Object.keys(dateGroups);
        // We sort the date groups matching the sortOrder
        uniqueDates.sort((a, b) => {
            // Find ISO date representations for date groups from first items
            const dateA = dateGroups[a][0].updated;
            const dateB = dateGroups[b][0].updated;
            return sortOrder === 'desc' 
                ? dateB.localeCompare(dateA) 
                : dateA.localeCompare(dateB);
        });

        uniqueDates.forEach(dateStr => {
            const itemsInGroup = dateGroups[dateStr];
            
            const groupDiv = document.createElement('div');
            groupDiv.className = 'timeline-date-group';
            
            const isGroupSelected = itemsInGroup.some(item => item.id === selectedId);
            if (isGroupSelected) {
                groupDiv.classList.add('active');
            }

            const headerDiv = document.createElement('div');
            headerDiv.className = 'timeline-date-header';
            headerDiv.innerHTML = `
                <div class="timeline-dot"></div>
                <h4>${dateStr}</h4>
            `;
            
            const cardsContainer = document.createElement('div');
            cardsContainer.className = 'timeline-cards';

            itemsInGroup.forEach(item => {
                const card = document.createElement('div');
                card.id = `card-${item.id}`;
                card.className = `release-card ${item.id === selectedId ? 'selected' : ''}`;
                
                const isFavorite = favoriteIds.has(item.id);
                const isRead = readIds.has(item.id);
                const categoryClass = getCategoryClass(item.category);
                
                // Get clean plain text snippet for preview
                let previewText = stripHtml(item.content);
                const searchTerm = searchInput.value;
                
                // Build Card DOM
                card.innerHTML = `
                    <div class="card-header">
                        <span class="badge ${categoryClass}">
                            ${!isRead ? '<span class="unread-dot" title="Unread Update"></span>' : ''}
                            ${item.category}
                        </span>
                        <div class="card-actions">
                            <button class="card-btn copy-card-btn" title="Copy Note Content">
                                <i class="fa-regular fa-clipboard"></i>
                            </button>
                            <button class="card-btn fav-btn ${isFavorite ? 'active-favorite' : ''}" title="Bookmark">
                                <i class="${isFavorite ? 'fa-solid' : 'fa-regular'} fa-star"></i>
                            </button>
                            <button class="card-btn share-btn" title="Copy Deep Link">
                                <i class="fa-solid fa-link"></i>
                            </button>
                        </div>
                    </div>
                    <div class="card-preview">${previewText}</div>
                    <div class="card-footer">
                        <div class="card-footer-left">
                            <i class="fa-regular fa-clock"></i>
                            <span>${item.updated}</span>
                        </div>
                        <div class="card-footer-right">
                            <code>${item.id}</code>
                        </div>
                    </div>
                `;

                // Handle Card Select Click (ignore if user clicked action buttons inside header)
                card.addEventListener('click', (e) => {
                    if (e.target.closest('.card-actions')) return;
                    selectRelease(item.id);
                });

                // Copy Content action trigger
                card.querySelector('.copy-card-btn').addEventListener('click', (e) => {
                    e.stopPropagation();
                    const plainText = `[${item.date}] [${item.category}]\n\n${stripHtml(item.content)}\n\nRead more: ${item.link}`;
                    navigator.clipboard.writeText(plainText)
                        .then(() => showToast('Note content copied!', 'success'))
                        .catch(() => showToast('Failed to copy content', 'error'));
                });

                // Favorite action trigger
                card.querySelector('.fav-btn').addEventListener('click', (e) => {
                    e.stopPropagation();
                    toggleFavorite(item.id);
                });

                // Share action trigger
                card.querySelector('.share-btn').addEventListener('click', (e) => {
                    e.stopPropagation();
                    const deepLink = `${window.location.origin}${window.location.pathname}#${item.id}`;
                    navigator.clipboard.writeText(deepLink)
                        .then(() => showToast('Deep link copied!', 'success'))
                        .catch(() => showToast('Failed to copy', 'error'));
                });

                // Highlight Search Query in preview text
                if (searchTerm) {
                    const previewElem = card.querySelector('.card-preview');
                    highlightDOM(previewElem, searchTerm);
                }

                cardsContainer.appendChild(card);
            });

            groupDiv.appendChild(headerDiv);
            groupDiv.appendChild(cardsContainer);
            timelineItems.appendChild(groupDiv);
        });

        // Ensure active selection remains scrolled into view or loaded on DOM
        if (selectedId) {
            const activeCard = document.getElementById(`card-${selectedId}`);
            if (activeCard && !activeCard.classList.contains('selected')) {
                activeCard.classList.add('selected');
            }
        }
    }

    // --- Core Filter Operations ---
    function applyFilters() {
        const query = searchInput.value.toLowerCase().trim();
        const startVal = startDateInput.value;
        const endVal = endDateInput.value;

        // Toggle clear search button visibility
        clearSearchBtn.style.display = query.length > 0 ? 'block' : 'none';
        
        // Show/hide reset date filter button
        resetDatesBtn.style.display = (startVal || endVal) ? 'block' : 'none';

        filteredReleases = allReleases.filter(item => {
            // 1. Search Query filter (matches description or category)
            const textMatch = !query || 
                stripHtml(item.content).toLowerCase().includes(query) || 
                item.category.toLowerCase().includes(query) ||
                item.date.toLowerCase().includes(query);
            
            // 2. Multi-select Categories filter
            const categoryMatch = activeCategories.size === 0 || activeCategories.has(item.category);
            
            // 3. Favorites only filter
            const favoriteMatch = !showFavoritesOnly || favoriteIds.has(item.id);
            
            // 4. Date range filters
            let dateMatch = true;
            if (startVal && item.updated < startVal) dateMatch = false;
            if (endVal && item.updated > endVal) dateMatch = false;

            return textMatch && categoryMatch && favoriteMatch && dateMatch;
        });

        // Sort results
        filteredReleases.sort((a, b) => {
            return sortOrder === 'desc' 
                ? b.updated.localeCompare(a.updated) 
                : a.updated.localeCompare(b.updated);
        });

        // Render timeline output
        renderTimeline();
        
        // If current selection is filtered out, clear detail panel
        if (selectedId && !filteredReleases.some(item => item.id === selectedId)) {
            selectRelease(null);
        } else if (selectedId) {
            // Selected item is still present, re-render its details (e.g. update search highlighting)
            selectRelease(selectedId);
        }
    }

    // --- Event Handlers & Subscriptions ---
    searchInput.addEventListener('input', applyFilters);
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchInput.focus();
        applyFilters();
    });

    startDateInput.addEventListener('change', applyFilters);
    endDateInput.addEventListener('change', applyFilters);
    
    resetDatesBtn.addEventListener('click', () => {
        startDateInput.value = '';
        endDateInput.value = '';
        applyFilters();
    });

    favoritesToggleBtn.addEventListener('click', () => {
        showFavoritesOnly = !showFavoritesOnly;
        favoritesToggleBtn.classList.toggle('active', showFavoritesOnly);
        applyFilters();
    });

    sortDescBtn.addEventListener('click', () => {
        sortOrder = 'desc';
        sortDescBtn.classList.add('active');
        sortAscBtn.classList.remove('active');
        applyFilters();
    });

    sortAscBtn.addEventListener('click', () => {
        sortOrder = 'asc';
        sortAscBtn.classList.add('active');
        sortDescBtn.classList.remove('active');
        applyFilters();
    });

    clearFiltersBtn.addEventListener('click', clearAllFilters);

    markAllReadBtn.addEventListener('click', () => {
        if (filteredReleases.length === 0) return;
        let newlyMarked = false;
        filteredReleases.forEach(item => {
            if (!readIds.has(item.id)) {
                readIds.add(item.id);
                newlyMarked = true;
            }
        });
        if (newlyMarked) {
            localStorage.setItem('bq_release_read', JSON.stringify([...readIds]));
            renderTimeline();
            showToast('All current updates marked as read', 'success');
        } else {
            showToast('All updates are already marked as read', 'info');
        }
    });
    
    function clearAllFilters() {
        searchInput.value = '';
        startDateInput.value = '';
        endDateInput.value = '';
        showFavoritesOnly = false;
        favoritesToggleBtn.classList.remove('active');
        activeCategories.clear();
        document.querySelectorAll('.category-pill').forEach(pill => {
            pill.className = 'category-pill';
        });
        applyFilters();
    }

    // --- Data Synchronizer (Ajax) ---
    function fetchReleaseNotes(forceRefresh = false) {
        // Toggle loader visual states
        timelineContainer.style.display = 'none';
        timelineEmpty.style.display = 'none';
        timelineLoader.style.display = 'flex';
        feedInfo.textContent = 'Synchronizing feed data...';
        
        refreshBtn.disabled = true;
        refreshBtn.querySelector('i').classList.add('fa-spin');
        
        const url = `/api/releases${forceRefresh ? '?refresh=true' : ''}`;
        
        fetch(url)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
                return res.json();
            })
            .then(data => {
                if (!data.success) throw new Error(data.error || 'Server error');
                
                allReleases = data.releases;
                lastUpdatedTime.textContent = data.last_updated.split(' ')[1] || data.last_updated;
                feedInfo.textContent = `Displaying ${allReleases.length} releases from XML feed.`;
                
                calculateStatistics();
                renderCategoryFilters();
                
                // Set page values
                timelineLoader.style.display = 'none';
                applyFilters();
                
                if (data.fetched_new) {
                    showToast('Feed fetched directly from Google Cloud!', 'success');
                } else if (forceRefresh) {
                    showToast('Feed parsed (using cached data)', 'info');
                }

                // Check for URL hash to load specific release on entry
                const hash = window.location.hash;
                if (hash && hash.startsWith('#item-')) {
                    const targetId = hash.substring(1);
                    if (allReleases.some(item => item.id === targetId)) {
                        // Scroll to the card element slightly after render finishes
                        setTimeout(() => {
                            selectRelease(targetId);
                            const activeCard = document.getElementById(`card-${targetId}`);
                            if (activeCard) {
                                activeCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }
                        }, 200);
                    }
                }
            })
            .catch(err => {
                console.error(err);
                timelineLoader.style.display = 'none';
                timelineEmpty.style.display = 'flex';
                feedInfo.textContent = 'Failed to sync with BigQuery XML feed.';
                showToast(`Sync error: ${err.message}`, 'error');
            })
            .finally(() => {
                refreshBtn.disabled = false;
                refreshBtn.querySelector('i').classList.remove('fa-spin');
            });
    }

    // Refresh sync click trigger
    refreshBtn.addEventListener('click', () => {
        fetchReleaseNotes(true);
    });

    // --- Export Functionalities ---
    exportJsonBtn.addEventListener('click', () => {
        if (filteredReleases.length === 0) {
            showToast('No items to export', 'error');
            return;
        }
        
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(filteredReleases, null, 2));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", dataStr);
        downloadAnchor.setAttribute("download", `bq_releases_${new Date().toISOString().slice(0, 10)}.json`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        showToast('JSON Export successful!', 'success');
    });

    exportCsvBtn.addEventListener('click', () => {
        if (filteredReleases.length === 0) {
            showToast('No items to export', 'error');
            return;
        }

        const headers = ["ID", "Date", "Updated", "Category", "Content", "Official Link"];
        const rows = filteredReleases.map(item => [
            item.id,
            item.date,
            item.updated,
            item.category,
            // Clean up html tags and convert double quotes to avoid CSV corruption
            stripHtml(item.content).replace(/"/g, '""').trim(),
            item.link
        ]);

        const csvContent = [headers, ...rows]
            .map(row => row.map(val => `"${val}"`).join(","))
            .join("\n");

        const dataStr = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", dataStr);
        downloadAnchor.setAttribute("download", `bq_releases_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        showToast('CSV Export successful!', 'success');
    });

    // Listen for hashchange event to navigate between notes via browser history/back button
    window.addEventListener('hashchange', () => {
        const hash = window.location.hash;
        if (hash && hash.startsWith('#item-')) {
            const targetId = hash.substring(1);
            if (selectedId !== targetId) {
                selectRelease(targetId);
                const activeCard = document.getElementById(`card-${targetId}`);
                if (activeCard) {
                    activeCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            }
        } else if (!hash && selectedId) {
            selectRelease(null);
        }
    });

    // --- Theme Management ---
    function initTheme() {
        const savedTheme = localStorage.getItem('bq_release_theme') || 'dark';
        applyTheme(savedTheme);
    }

    function applyTheme(theme) {
        if (theme === 'light') {
            document.body.classList.add('light-theme');
            themeToggleBtn.innerHTML = '<i class="fa-solid fa-moon"></i>';
            themeToggleBtn.title = 'Switch to Dark Theme';
        } else {
            document.body.classList.remove('light-theme');
            themeToggleBtn.innerHTML = '<i class="fa-solid fa-sun"></i>';
            themeToggleBtn.title = 'Switch to Light Theme';
        }
        localStorage.setItem('bq_release_theme', theme);
    }

    themeToggleBtn.addEventListener('click', () => {
        const isCurrentlyLight = document.body.classList.contains('light-theme');
        applyTheme(isCurrentlyLight ? 'dark' : 'light');
        showToast(`${isCurrentlyLight ? 'Dark' : 'Light'} theme applied!`, 'success');
    });

    // --- Init ---
    initTheme();
    updateFavoritesBadge();
    fetchReleaseNotes(false); // First fetch (uses server cache if fresh)
});
