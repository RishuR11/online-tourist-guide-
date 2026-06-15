/**
 * Smart Online Tourist Guide
 * Core JavaScript Engine (Vanilla ES6)
 * Handles Google Maps API, Directions, Places, and Web Speech API.
 */

let map;
let routingLayer = null;
let markers = [];
let currentLocationMarker = null;
let voiceActive = false;
let currentRouteSteps = [];
let routeEndPos = null;
let tripItinerary = []; // Stores itinerary waypoints

// SpeechSynthesis API Global
const synth = window.speechSynthesis;
let voiceUtterance = null;

/**
 * Main Initialization Callback from Google Maps API
 */
function initSmartGuide() {
    console.log("LocationIQ API Loaded. Initializing Engine...");

    // Hide Loader
    const loader = document.getElementById('mapLoader');
    if (loader) loader.classList.add('d-none');

    // Default Coordinates (Fallback to roughly geographic center or major city)
    const defaultLocation = [40.7128, -74.0060]; // NYC [lat, lng]

    // Initialize Leaflet Map Instance
    map = L.map('map', {
        zoomControl: true,
        attributionControl: false
    }).setView(defaultLocation, 13);

    // Add LocationIQ Tile Layer
    const apiKey = window.LOCATIONIQ_API_KEY || '';
    const baseLayer = L.tileLayer(`https://{s}-tiles.locationiq.com/v3/streets/r/{z}/{x}/{y}.png?key=${apiKey}`, {
        subdomains: 'abc',
        attribution: '© LocationIQ',
        maxZoom: 18,
        updateWhenIdle: true
    }).addTo(map);

    // Timeout to ensure map is rendered
    setTimeout(() => { if (map) map.invalidateSize(); }, 500);

    // Watch for container resizes to prevent gray tiles
    const mapDiv = document.getElementById('map');
    if (mapDiv) {
        new ResizeObserver(() => {
            if (map) map.invalidateSize();
        }).observe(mapDiv);
    }

    // Store layer reference for satellite toggle mapping
    map.baseLayer = baseLayer;

    // Initialize Autocomplete Inputs
    initAutocomplete();

    // Load Defaults Data (History & Favorites & Itinerary)
    loadUserFavorites();
    loadUserHistory();
    loadItinerary();

    // Attempt Geolocation based start
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const pos = [position.coords.latitude, position.coords.longitude];
                map.setView(pos, 13);
            },
            () => { console.log('Geolocation denied/failed.'); }
        );
    }

    // Attach Event Listeners
    attachEventListeners();

    // Handle URL parameters for Mega Menu routing
    const urlParams = new URLSearchParams(window.location.search);
    const destinationParam = urlParams.get('destination');
    if (destinationParam) {
        // Find destination input
        const destInput = document.getElementById('destination-input');
        if (destInput) {
            destInput.value = destinationParam;

            // Trigger input event to enable calculate button
            const event = new Event('input');
            destInput.dispatchEvent(event);
        }
    }
}

/**
 * Setup Google Places Autocomplete on Inputs
 */
function initAutocomplete() {
    const originInput = document.getElementById('origin-input');
    const destInput = document.getElementById('destination-input');
    const itineraryInput = document.getElementById('itinerary-input');

    if (!originInput || !destInput) return; // Not on dashboard

    // Create datalists for native browser dropdowns
    const originList = document.createElement('datalist');
    originList.id = 'origin-suggestions';
    originInput.setAttribute('list', 'origin-suggestions');
    document.body.appendChild(originList);

    const destList = document.createElement('datalist');
    destList.id = 'dest-suggestions';
    destInput.setAttribute('list', 'dest-suggestions');
    document.body.appendChild(destList);

    let itineraryList = null;
    if (itineraryInput) {
        itineraryList = document.createElement('datalist');
        itineraryList.id = 'itinerary-suggestions';
        itineraryInput.setAttribute('list', 'itinerary-suggestions');
        document.body.appendChild(itineraryList);
    }

    const apiKey = window.LOCATIONIQ_API_KEY;
    let debounceTimer;

    const fetchSuggestions = (inputElem, listElem) => {
        const query = inputElem.value;
        if (query.length < 3) return; // save API hits

        fetchWithRetry(`https://api.locationiq.com/v1/autocomplete.php?key=${apiKey}&q=${encodeURIComponent(query)}&limit=5`)
            .then(data => {
                listElem.innerHTML = '';
                if (!data.error) {
                    data.forEach(item => {
                        const option = document.createElement('option');
                        option.value = item.display_name;
                        option.setAttribute('data-lat', item.lat);
                        option.setAttribute('data-lon', item.lon);
                        listElem.appendChild(option);
                    });
                }
            }).catch(err => console.error("LocationIQ Autocomplete err", err));
    };

    const handleInput = (inputElem, listElem) => {
        checkInputs();

        // Find if selected from datalist
        const options = listElem.options;
        for (let i = 0; i < options.length; i++) {
            if (options[i].value === inputElem.value) {
                const lat = options[i].getAttribute('data-lat');
                const lon = options[i].getAttribute('data-lon');
                inputElem.setAttribute('data-lat', lat);
                inputElem.setAttribute('data-lon', lon);

                // Pan map to selected location
                if (map) {
                    map.setView([parseFloat(lat), parseFloat(lon)], 15);
                }

                return; // Selected from list, skip fetching suggestions
            }
        }

        inputElem.removeAttribute('data-lat');
        inputElem.removeAttribute('data-lon');

        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchSuggestions(inputElem, listElem), 500);
    };

    const checkInputs = () => {
        const calculateBtn = document.getElementById('calculateRouteBtn');
        if (originInput.value && destInput.value) {
            calculateBtn.removeAttribute('disabled');
        } else {
            calculateBtn.setAttribute('disabled', 'true');
        }

        const addStopBtn = document.getElementById('addStopBtn');
        if (addStopBtn && itineraryInput) {
            if (itineraryInput.value && itineraryInput.hasAttribute('data-lat')) {
                addStopBtn.removeAttribute('disabled');
            } else {
                addStopBtn.setAttribute('disabled', 'true');
            }
        }
    };

    originInput.addEventListener('input', () => handleInput(originInput, originList));
    destInput.addEventListener('input', () => handleInput(destInput, destList));
    if (itineraryInput && itineraryList) {
        itineraryInput.addEventListener('input', () => handleInput(itineraryInput, itineraryList));
    }

    // Check initial state
    checkInputs();
}

/**
 * Event Listeners Registration
 */
function attachEventListeners() {
    const apiKey = window.LOCATIONIQ_API_KEY;

    // Itinerary Feature
    const addStopBtn = document.getElementById('addStopBtn');
    if (addStopBtn) {
        addStopBtn.addEventListener('click', addItineraryStop);
    }
    const clearItineraryBtn = document.getElementById('clearItineraryBtn');
    if (clearItineraryBtn) {
        clearItineraryBtn.addEventListener('click', clearItinerary);
    }

    // Current Location Button
    const currLocationBtn = document.getElementById('useCurrentLocation');
    if (currLocationBtn) {
        currLocationBtn.addEventListener('click', () => {
            if (navigator.geolocation) {
                currLocationBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        const lat = position.coords.latitude;
                        const lng = position.coords.longitude;

                        fetch(`https://us1.locationiq.com/v1/reverse.php?key=${apiKey}&lat=${lat}&lon=${lng}&format=json`)
                            .then(res => res.json())
                            .then(data => {
                                currLocationBtn.innerHTML = '<i class="fas fa-crosshairs"></i>';
                                const originInput = document.getElementById('origin-input');

                                if (data && data.display_name) {
                                    originInput.value = data.display_name;
                                } else {
                                    originInput.value = lat + ", " + lng;
                                }

                                originInput.setAttribute('data-lat', lat);
                                originInput.setAttribute('data-lon', lng);

                                const event = new Event('input');
                                originInput.dispatchEvent(event);

                                if (map) {
                                    map.setView([lat, lng], 16);
                                    if (currentLocationMarker) currentLocationMarker.remove();
                                    currentLocationMarker = L.circleMarker([lat, lng], {
                                        radius: 9,
                                        fillColor: "#0284c7",
                                        color: "#ffffff",
                                        weight: 2,
                                        opacity: 1,
                                        fillOpacity: 1
                                    }).addTo(map).bindPopup("Your Location");
                                }
                            })
                            .catch(() => {
                                currLocationBtn.innerHTML = '<i class="fas fa-crosshairs"></i>';
                                const originInput = document.getElementById('origin-input');
                                originInput.value = lat + ", " + lng;
                                originInput.setAttribute('data-lat', lat);
                                originInput.setAttribute('data-lon', lng);

                                const event = new Event('input');
                                originInput.dispatchEvent(event);
                            });
                    },
                    (error) => {
                        currLocationBtn.innerHTML = '<i class="fas fa-crosshairs"></i>';
                        alert("Error getting location: " + error.message);
                    },
                    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
                );
            }
        });
    }

    // Calculate Route Main Action
    const calcBtn = document.getElementById('calculateRouteBtn');
    if (calcBtn) {
        calcBtn.addEventListener('click', calculateAndDisplayRoute);
    }

    // Clear Route
    const clearBtn = document.getElementById('clearRouteBtn');
    if (clearBtn) {
        clearBtn.addEventListener('click', resetDashboard);
    }

    // Nearby Close
    const closeNearby = document.getElementById('closeNearbyBtn');
    if (closeNearby) {
        closeNearby.addEventListener('click', () => {
            document.getElementById('nearbyState').classList.add('d-none');
            clearMarkers();
        });
    }

    // Voice Navigation FAB
    const voiceFab = document.getElementById('voiceNavToggle');
    if (voiceFab) {
        voiceFab.addEventListener('click', toggleVoiceNavigation);
    }
    // Custom Map Type Toggles
    const btnMap = document.getElementById('btn-map-type');
    const btnSat = document.getElementById('btn-satellite-type');

    if (btnMap && btnSat && map && map.baseLayer) {
        btnMap.addEventListener('click', () => {
            map.baseLayer.setUrl(`https://{s}-tiles.locationiq.com/v3/streets/r/{z}/{x}/{y}.png?key=${apiKey}`);
            btnMap.classList.replace('bg-light', 'bg-white');
            btnMap.classList.replace('text-muted', 'text-primary');
            btnSat.classList.replace('bg-white', 'bg-light');
            btnSat.classList.replace('text-primary', 'text-muted');
        });

        btnSat.addEventListener('click', () => {
            // Using OSM fallback for satellite or standard LocationIQ if available
            map.baseLayer.setUrl(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`);
            btnSat.classList.replace('bg-light', 'bg-white');
            btnSat.classList.replace('text-muted', 'text-primary');
            btnMap.classList.replace('bg-white', 'bg-light');
            btnMap.classList.replace('text-primary', 'text-muted');
        });
    }
}

/**
 * Fetch with automatic rate limit retry for LocationIQ
 */
async function fetchWithRetry(url, options = {}, retries = 4) {
    let delay = 1000;
    for (let i = 0; i < retries; i++) {
        let res = await fetch(url, options);
        let data = await res.json();

        // If there's an error about rate limiting, wait and retry
        if (data && (data.error === "Rate Limited Second" || data.error === "Rate Limited Minute" || data.error === "Rate Limited")) {
            console.warn(`LocationIQ Rate Limit hit. Retrying in ${delay}ms... (Attempt ${i + 1} of ${retries})`);
            await new Promise(r => setTimeout(r, delay));
            delay += 1000; // Exponentially increase delay
        } else {
            // Success or different error
            return data;
        }
    }

    // Fallback: one last attempt
    let res = await fetch(url, options);
    return await res.json();
}

/**
 * Geocode Address helper
 */
async function geocodeAddress(address, inputElemId) {
    const inputElem = document.getElementById(inputElemId);
    if (inputElem && inputElem.hasAttribute('data-lat') && inputElem.hasAttribute('data-lon')) {
        return [parseFloat(inputElem.getAttribute('data-lon')), parseFloat(inputElem.getAttribute('data-lat'))];
    }

    // Try parsing loose lat,lng pattern
    const latLngMatch = address.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/);
    if (latLngMatch) {
        return [parseFloat(latLngMatch[2]), parseFloat(latLngMatch[1])]; // lon, lat
    }

    const apiKey = window.LOCATIONIQ_API_KEY;
    const data = await fetchWithRetry(`https://us1.locationiq.com/v1/search.php?key=${apiKey}&q=${encodeURIComponent(address)}&format=json&limit=1`);
    if (data && data.length > 0 && !data.error) {
        return [parseFloat(data[0].lon), parseFloat(data[0].lat)]; // lon, lat for routing
    }

    if (data && data.error) console.error("Geocoding API Error:", data.error);

    // If failed, try parsing out just the first part (most specific)
    const parts = address.split(',');
    if (parts.length > 1) {
        const simplifiedAddress = parts[0].trim();
        const dataSimp = await fetchWithRetry(`https://us1.locationiq.com/v1/search.php?key=${apiKey}&q=${encodeURIComponent(simplifiedAddress)}&format=json&limit=1`);

        if (dataSimp && dataSimp.length > 0 && !dataSimp.error) {
            return [parseFloat(dataSimp[0].lon), parseFloat(dataSimp[0].lat)];
        }
        if (dataSimp && dataSimp.error) console.error("Geocoding Fallback API Error:", dataSimp.error);
    }

    throw new Error("Location not found: " + address);
}

/**
 * Calculate & Render Directions
 */
async function calculateAndDisplayRoute() {
    const origin = document.getElementById('origin-input').value;
    const dest = document.getElementById('destination-input').value;
    const modeRadio = document.querySelector('input[name="travelMode"]:checked');
    const modeMap = { 'DRIVING': 'driving', 'WALKING': 'walking', 'TRANSIT': 'driving' };
    const mode = modeMap[modeRadio.value] || 'driving';

    if (!origin || !dest) return;

    // Save history to db asynchronously
    saveSearchHistory(origin, dest);

    const calcBtn = document.getElementById('calculateRouteBtn');
    const ogBtnText = calcBtn.innerHTML;
    calcBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Routing...';

    try {
        const originCoords = await geocodeAddress(origin, 'origin-input'); // [lon, lat]
        const destCoords = await geocodeAddress(dest, 'destination-input'); // [lon, lat]
        const apiKey = window.LOCATIONIQ_API_KEY;

        const dirUrl = `https://us1.locationiq.com/v1/directions/${mode}/${originCoords[0]},${originCoords[1]};${destCoords[0]},${destCoords[1]}?key=${apiKey}&steps=true&alternatives=true&geometries=geojson&overview=full`;

        const data = await fetchWithRetry(dirUrl);

        calcBtn.innerHTML = ogBtnText;

        if (data.routes && data.routes.length > 0) {
            // UI Transitions
            document.getElementById('defaultState').classList.add('d-none');
            document.getElementById('nearbyState').classList.add('d-none');
            document.getElementById('routeState').classList.remove('d-none');
            document.getElementById('clearRouteBtn').style.display = 'block';

            if (routingLayer) { map.removeLayer(routingLayer); }

            const route = data.routes[0];
            const leg = route.legs[0];

            // Render main route
            routingLayer = L.geoJSON(route.geometry, {
                style: { color: '#0284c7', weight: 6, opacity: 0.8 }
            }).addTo(map);

            map.fitBounds(routingLayer.getBounds(), { padding: [50, 50] });

            // Track for voice / saving
            currentRouteSteps = leg.steps || [];
            routeEndPos = [destCoords[1], destCoords[0]]; // [lat, lng] for markers

            const durationMins = Math.round(route.duration / 60);
            const durationText = durationMins > 60 ? Math.floor(durationMins / 60) + ' hr ' + (durationMins % 60) + ' min' : durationMins + ' min';
            const distanceText = (route.distance / 1000).toFixed(1) + ' km';

            // Update Route summary card UI
            document.getElementById('routeDurationDisplay').textContent = durationText;
            document.getElementById('routeDistanceDisplay').textContent = distanceText;
            document.getElementById('routeSummaryName').textContent = dest.substring(0, 20) + '...';

            const instructionsDiv = document.getElementById('directions-instructions');
            let instrHtml = '<ul class="list-group list-group-flush">';
            if (leg.steps) {
                leg.steps.forEach(step => {
                    instrHtml += `<li class="list-group-item px-0 py-2 small border-bottom-0"><i class="fas fa-arrow-right text-muted me-2"></i> ${step.maneuver.instruction || step.name || 'Proceed'}</li>`;
                });
            }
            instrHtml += '</ul>';
            instructionsDiv.innerHTML = instrHtml;

            // Display Alternate Routes if present
            if (data.routes.length > 1) {
                renderAlternatives(data.routes);
            } else {
                document.getElementById('alternativesContainer').classList.add('d-none');
            }

            // Show Voice Button & Nearby actions
            const voiceFab = document.getElementById('voiceNavToggle');
            voiceFab.classList.remove('d-none');

            // Trigger initial voice instruction if active
            if (voiceActive) {
                const stepInstr = currentRouteSteps[0] ? (currentRouteSteps[0].maneuver.instruction || currentRouteSteps[0].name || 'Proceed') : 'Proceed';
                const t = `Route calculated. Trip will take ${durationText}. ${stepInstr}`;
                playVoice(t);
            }

            // Show nearby actions for destination
            showDestinationActions(routeEndPos, dest);
        } else {
            const errorMsg = data.error || data.message || data.code || "Directions request failed or no route found.";
            alert("Routing Error: " + errorMsg);
        }
    } catch (err) {
        calcBtn.innerHTML = ogBtnText;
        alert(err.message);
    }
}

/**
 * Handle Alternate routes UI
 */
function renderAlternatives(routes) {
    const container = document.getElementById('alternativesContainer');
    const list = document.getElementById('alternativesList');

    container.classList.remove('d-none');
    list.innerHTML = '';

    // Start loop from 1 (skipping 0, which is rendered as main)
    for (let i = 1; i < routes.length && i <= 2; i++) {
        const route = routes[i];

        const durationMins = Math.round(route.duration / 60);
        const durationText = durationMins > 60 ? Math.floor(durationMins / 60) + ' hr ' + (durationMins % 60) + ' min' : durationMins + ' min';
        const distanceText = (route.distance / 1000).toFixed(1) + ' km';

        const card = document.createElement('div');
        card.className = 'card border overflow-hidden p-2 bg-light place-item';
        card.innerHTML = `
            <div class="d-flex justify-content-between align-items-center">
                <div>
                    <h6 class="fw-bold mb-0 text-dark">${durationText}</h6>
                    <small class="text-muted">Alternative Route</small>
                </div>
                <div>
                    <span class="badge bg-secondary">${distanceText}</span>
                </div>
            </div>
        `;
        card.onclick = () => {
            if (routingLayer) { map.removeLayer(routingLayer); }
            routingLayer = L.geoJSON(route.geometry, {
                style: { color: '#0284c7', weight: 6, opacity: 0.8 }
            }).addTo(map);
            map.fitBounds(routingLayer.getBounds(), { padding: [50, 50] });

            document.getElementById('routeDurationDisplay').textContent = durationText;
            document.getElementById('routeDistanceDisplay').textContent = distanceText;
            document.getElementById('routeSummaryName').textContent = 'Alternative Route';

            const leg = route.legs[0];
            const instructionsDiv = document.getElementById('directions-instructions');
            let instrHtml = '<ul class="list-group list-group-flush">';
            leg.steps.forEach(step => {
                instrHtml += `<li class="list-group-item px-0 py-2 small border-bottom-0"><i class="fas fa-arrow-right text-muted me-2"></i> ${step.maneuver.instruction || step.name || 'Proceed'}</li>`;
            });
            instrHtml += '</ul>';
            instructionsDiv.innerHTML = instrHtml;
            currentRouteSteps = leg.steps;
        };
        list.appendChild(card);
    }
}

/**
 * Inject destination actions (Favorite / Nearby)
 */
function showDestinationActions(latlng, placeName) {
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'd-flex gap-2 mt-3';
    actionsDiv.id = 'destinationActionsBar';

    // Heart Action
    actionsDiv.innerHTML = `
        <button class="btn btn-outline-danger flex-fill shadow-sm" id="btn-save-fav">
            <i class="fas fa-heart me-1"></i> Save Place
        </button>
        <button class="btn btn-outline-primary flex-fill shadow-sm" id="btn-explore-nearby">
            <i class="fas fa-search-location me-1"></i> Nearby
        </button>
        <div class="input-group flex-fill shadow-sm" style="flex: 2;">
            <select id="plannerAiLangSelect" class="form-select border-info text-dark" style="max-width: 80px; padding-left: 0.5rem; padding-right: 0.5rem; cursor: pointer;">
                <option value="English" data-code="en-IN" title="English">EN</option>
                <option value="Hindi" data-code="hi-IN" title="Hindi">HI</option>
                <option value="Bengali" data-code="bn-IN" title="Bengali">BN</option>
                <option value="Telugu" data-code="te-IN" title="Telugu">TE</option>
                <option value="Marathi" data-code="mr-IN" title="Marathi">MR</option>
                <option value="Tamil" data-code="ta-IN" title="Tamil">TA</option>
                <option value="Gujarati" data-code="gu-IN" title="Gujarati">GU</option>
                <option value="Kannada" data-code="kn-IN" title="Kannada">KN</option>
                <option value="Malayalam" data-code="ml-IN" title="Malayalam">ML</option>
            </select>
            <button class="btn btn-outline-info" id="btn-ai-guide" style="color: #6366f1; border-color: #0dcaf0;">
                <i class="fas fa-sparkles me-1 text-warning"></i> AI Guide
            </button>
        </div>
    `;

    // Append into route details card body
    const cbody = document.querySelector('#routeState .card-body');
    // Clean up old ones
    if (document.getElementById('destinationActionsBar')) {
        document.getElementById('destinationActionsBar').remove();
    }
    cbody.appendChild(actionsDiv);

    // Attach listeners
    document.getElementById('btn-save-fav').addEventListener('click', (e) => {
        const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
        const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
        saveFavoritePlace(placeName, lat, lng, e.currentTarget);
    });

    document.getElementById('btn-explore-nearby').addEventListener('click', () => {
        document.getElementById('nearbyState').classList.remove('d-none');
        document.getElementById('defaultState').classList.add('d-none');
        document.getElementById('aiGuideState').classList.add('d-none');
        searchNearby('hospital', latlng);
        // Scroll down
        document.getElementById('panelContent').scrollTo(0, document.body.scrollHeight);
    });

    document.getElementById('btn-ai-guide').addEventListener('click', (e) => {
        const langSelect = document.getElementById('plannerAiLangSelect');
        const langValue = langSelect.options[langSelect.selectedIndex].value;
        const langCode = langSelect.options[langSelect.selectedIndex].getAttribute('data-code');

        const btn = e.currentTarget;
        const ogContent = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Asking...';
        btn.disabled = true;
        langSelect.disabled = true;

        document.getElementById('aiGuideState').classList.remove('d-none');
        document.getElementById('nearbyState').classList.add('d-none');
        document.getElementById('defaultState').classList.add('d-none');

        // Scroll down
        document.getElementById('panelContent').scrollTo(0, document.body.scrollHeight);

        window._aiGuideHistory = [];
        const followupInput = document.getElementById('aiGuideFollowupInput');

        function appendChatMessage(role, text) {
            const summaryBox = document.getElementById('aiGuideContent');
            const msgDiv = document.createElement('div');
            msgDiv.style.padding = '10px 15px';
            msgDiv.style.borderRadius = '15px';
            msgDiv.style.maxWidth = '90%';
            msgDiv.style.wordWrap = 'break-word';

            if (role === 'user') {
                msgDiv.style.backgroundColor = '#eef2ff';
                msgDiv.style.color = '#4f46e5';
                msgDiv.style.alignSelf = 'flex-end';
                msgDiv.style.borderBottomRightRadius = '0';
                msgDiv.innerHTML = `<strong>You:</strong><br>${text}`;
            } else {
                msgDiv.style.backgroundColor = '#ffffff';
                msgDiv.style.color = '#333';
                msgDiv.style.border = '1px solid #e2e8f0';
                msgDiv.style.alignSelf = 'flex-start';
                msgDiv.style.borderBottomLeftRadius = '0';
                msgDiv.innerHTML = `<strong>AI Guide:</strong><br>${text.replace(/\n/g, '<br>')}
                    <div class="mt-2 text-end">
                        <button class="btn btn-sm btn-outline-primary rounded-circle btn-planner-voice" title="Pause/Play" style="width: 30px; height: 30px; padding: 0;">
                            <i class="fas fa-pause"></i>
                        </button>
                    </div>
                `;
            }
            summaryBox.appendChild(msgDiv);
            summaryBox.scrollTop = summaryBox.scrollHeight;
            return msgDiv;
        }

        function fetchAiGuide(query) {
            const summaryBox = document.getElementById('aiGuideContent');
            
            // Clear initial
            if (window._aiGuideHistory.length === 0 && !query) {
                summaryBox.innerHTML = '';
            }
            
            if (query) {
                appendChatMessage('user', query);
            } else if (window._aiGuideHistory.length === 0) {
                appendChatMessage('user', `Tell me about ${placeName}`);
            }

            const loaderDiv = document.createElement('div');
            loaderDiv.id = 'aiLoader';
            loaderDiv.className = 'text-center py-2 text-primary';
            loaderDiv.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Thinking...';
            summaryBox.appendChild(loaderDiv);
            summaryBox.scrollTop = summaryBox.scrollHeight;

            followupInput.disabled = true;

            let payloadHistory = window._aiGuideHistory.length > 0 ? [...window._aiGuideHistory] : null;
            if (query && payloadHistory) {
                payloadHistory.push({ role: "user", content: query });
            }

            fetch('/api/ai_guide', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ location: placeName, language: langValue, history: payloadHistory })
            })
                .then(res => res.json())
                .then(data => {
                    const activeLoader = document.getElementById('aiLoader');
                    if (activeLoader) activeLoader.remove();

                    btn.disabled = false;
                    langSelect.disabled = false;
                    btn.innerHTML = '<i class="fas fa-check-circle me-1 text-success"></i> Ready';

                    document.getElementById('aiGuideFollowupContainer').style.display = 'block';
                    followupInput.disabled = false;
                    if (query) followupInput.focus();

                    if (data.success) {
                        if (query) {
                            window._aiGuideHistory.push({ role: "user", content: query });
                        } else {
                            window._aiGuideHistory.push({ role: "user", content: `Tell me about ${placeName}` });
                        }
                        window._aiGuideHistory.push({ role: "assistant", content: data.guide });

                        const msgNode = appendChatMessage('assistant', data.guide);
                        const planPlayBtn = msgNode.querySelector('.btn-planner-voice');

                        if (window.speechSynthesis) window.speechSynthesis.cancel();
                        if (window._currentGuideAudio) window._currentGuideAudio.pause();

                        function playPlannerGuide() {
                            const curPlayIcon = planPlayBtn.querySelector('i');
                            
                            if (window._currentGuideAudio && window._currentGuideAudio.src) {
                                window._currentGuideAudio.play();
                                if (curPlayIcon) curPlayIcon.className = 'fas fa-pause';
                                window._isPlannerPaused = false;
                                return;
                            }
                            
                            if (curPlayIcon) curPlayIcon.className = 'fas fa-spinner fa-spin';
                            
                            fetch('/api/tts', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ text: data.guide, lang_code: langCode })
                            })
                            .then(res => {
                                if (!res.ok) throw new Error('TTS server error');
                                return res.blob();
                            })
                            .then(blob => {
                                const url = URL.createObjectURL(blob);
                                window._currentGuideAudio = new Audio(url);
                                window._currentGuideAudio.play();
                                if (curPlayIcon) curPlayIcon.className = 'fas fa-pause';
                                window._isPlannerPaused = false;
                                
                                window._currentGuideAudio.onended = () => {
                                    if (curPlayIcon) curPlayIcon.className = 'fas fa-play';
                                    window._isPlannerPaused = false;
                                };
                                window._currentGuideAudio.onerror = () => {
                                    if (curPlayIcon) curPlayIcon.className = 'fas fa-play';
                                    window._isPlannerPaused = false;
                                };
                            })
                            .catch(err => {
                                console.error('TTS Error:', err);
                                if (curPlayIcon) curPlayIcon.className = 'fas fa-play';
                            });
                        }

                        const planPlayIcon = planPlayBtn.querySelector('i');
                        playPlannerGuide();

                        planPlayBtn.addEventListener('click', function () {
                            if (window._isPlannerPaused && window._currentGuideAudio) {
                                window._isPlannerPaused = false;
                                window._currentGuideAudio.play();
                                planPlayIcon.className = 'fas fa-pause';
                            } else if (window._currentGuideAudio && !window._currentGuideAudio.paused) {
                                window._isPlannerPaused = true;
                                window._currentGuideAudio.pause();
                                planPlayIcon.className = 'fas fa-play';
                            } else {
                                window._isPlannerPaused = false;
                                playPlannerGuide();
                            }
                        });
                    } else {
                        summaryBox.innerHTML = `<div class="alert alert-danger"><i class="fas fa-exclamation-triangle"></i> failed to generate guide: ${data.error || 'Unknown error'}</div>`;
                    }
                })
                .catch(err => {
                    btn.disabled = false;
                    btn.innerHTML = ogContent;
                    summaryBox.innerHTML = `<div class="alert alert-danger">Network Error: Could not connect to AI service.</div>`;
                });
        }

        // Setup Follow-up Input Event Listener
        followupInput.onkeypress = function (e) {
            if (e.key === 'Enter') {
                const query = followupInput.value.trim();
                if (query) {
                    if (window.speechSynthesis) window.speechSynthesis.cancel();
                    followupInput.value = ''; // clear input
                    fetchAiGuide(query);
                }
            }
        };

        // Initial fetch
        fetchAiGuide(null);
    });
}

/**
 * Nearby Discovery LocationIQ API
 */
function searchNearby(type, location) {
    // Check buttons
    const btns = document.querySelectorAll('#nearbyState button.rounded-pill');
    btns.forEach(b => b.classList.remove('active', 'btn-primary'));

    if (window.event && window.event.target) {
        window.event.target.classList.add('active', 'btn-primary');
        window.event.target.classList.remove('btn-outline-secondary');
    }

    const searchLoc = location || routeEndPos || (map ? [map.getCenter().lat, map.getCenter().lng] : null);
    if (!searchLoc) return;

    const apiKey = window.LOCATIONIQ_API_KEY;
    const typeMap = {
        'hospital': 'amenity:hospital',
        'restaurant': 'amenity:restaurant',
        'lodging': 'tourism:hotel',
        'subway_station': 'railway:station',
        'police': 'amenity:police',
        'pharmacy': 'amenity:pharmacy',
        'atm': 'amenity:atm'
    };
    const tag = typeMap[type] || 'amenity:hospital';

    // Check array or object
    const lat = Array.isArray(searchLoc) ? searchLoc[0] : (searchLoc.lat || searchLoc.lat());
    const lng = Array.isArray(searchLoc) ? searchLoc[1] : (searchLoc.lng || searchLoc.lng());

    const container = document.getElementById('nearbyList');
    container.innerHTML = '<div class="text-center py-3"><i class="fas fa-spinner fa-spin text-primary"></i></div>';

    fetchWithRetry(`https://us1.locationiq.com/v1/nearby.php?key=${apiKey}&lat=${lat}&lon=${lng}&tag=${tag}&radius=2000&format=json`)
        .then(results => {
            container.innerHTML = '';
            clearMarkers();

            if (!results.error && results.length > 0) {
                // Limit to top 10
                for (let i = 0; i < Math.min(results.length, 10); i++) {
                    const place = results[i];

                    // Create map marker
                    createMarker(place);

                    const photoUrl = 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?w=100&q=80';
                    const item = document.createElement('div');
                    item.className = 'd-flex place-item p-2 border rounded-3 bg-white align-items-center mb-2';
                    item.innerHTML = `
                        <div class="flex-shrink-0">
                            <img src="${photoUrl}" class="rounded-2" style="width: 70px; height: 70px; object-fit: cover;" alt="${place.name}">
                        </div>
                        <div class="flex-grow-1 ms-3">
                            <h6 class="fw-bold mb-1 text-truncate" style="max-width: 200px;">${place.name || 'Unnamed Place'}</h6>
                            <small class="text-muted d-block text-capitalize"><i class="fas fa-tag"></i> ${place.class || 'Place'}</small>
                        </div>
                    `;
                    // Pan map on click
                    item.addEventListener('click', () => {
                        window.flyToPlace(parseFloat(place.lat), parseFloat(place.lon));
                    });
                    container.appendChild(item);
                }
            } else {
                container.innerHTML = '<p class="text-muted small">No places found nearby in this category.</p>';
            }
        })
        .catch(err => {
            container.innerHTML = '<p class="text-muted small">Error finding nearby places.</p>';
        });
}

function createMarker(place) {
    const lat = parseFloat(place.lat);
    const lon = parseFloat(place.lon);

    const customIcon = L.divIcon({
        className: 'custom-div-icon',
        html: "<div style='background-color:#ff6b00; width:12px; height:12px; border-radius:50%; border:2px solid white; box-shadow:0 0 4px rgba(0,0,0,0.3);'></div>",
        iconSize: [12, 12],
        iconAnchor: [6, 6]
    });

    const marker = L.marker([lat, lon], { icon: customIcon }).addTo(map);
    const escapedName = (place.name || 'Unnamed Place').replace(/'/g, "\\'");
    marker.bindPopup(`
      <div class="text-center p-1">
        <strong class="d-block mb-1">${place.name || 'Unnamed Place'}</strong>
        <span class="text-muted small d-block mb-2 text-capitalize">${place.class || ''}</span>
        <button class="btn btn-sm btn-primary w-100" onclick="window.routeToMarker(${lat}, ${lon}, '${escapedName}')">
          <i class="fas fa-directions"></i> Get Directions
        </button>
      </div>
    `);
    
    // Automatically route when the marker is clicked
    marker.on('click', () => {
        window.routeToMarker(lat, lon, escapedName);
    });

    markers.push(marker);
}

window.routeToMarker = function(lat, lng, name) {
    const destInput = document.getElementById('destination-input');
    if (destInput) {
        destInput.value = name;
        destInput.setAttribute('data-lat', lat);
        destInput.setAttribute('data-lon', lng);
        
        const calcBtn = document.getElementById('calculateRouteBtn');
        if (calcBtn) calcBtn.removeAttribute('disabled');
        
        // Ensure origin is set so route can be calculated; if empty, recalculate won't do anything
        if (document.getElementById('origin-input').value) {
            calculateAndDisplayRoute();
        } else {
            document.getElementById('origin-input').focus();
        }
    }
};

function clearMarkers() {
    for (let i = 0; i < markers.length; i++) {
        map.removeLayer(markers[i]);
    }
    markers = [];
}

/**
 * Web Speech API Voice Navigation Integration
 */
function toggleVoiceNavigation() {
    voiceActive = !voiceActive;
    const fab = document.getElementById('voiceNavToggle');
    const icon = document.getElementById('voiceIcon');

    if (voiceActive) {
        fab.classList.add('active', 'bg-warning');
        icon.classList.replace('fa-microphone-slash', 'fa-microphone');

        // Start Reading
        if (currentRouteSteps.length > 0) {
            const stepInstr = currentRouteSteps[0].maneuver.instruction || currentRouteSteps[0].name || '';
            const rawInstructions = stepInstr.replace(/<[^>]+>/g, '');
            playVoice("Voice assistance activated. Starting route. " + rawInstructions);
        } else {
            playVoice("Voice assistance activated. Please calculate a route first.");
        }

    } else {
        fab.classList.remove('active', 'bg-warning');
        icon.classList.replace('fa-microphone', 'fa-microphone-slash');
        if (window.speechSynthesis.speaking) {
            window.speechSynthesis.cancel();
        }
    }
}

/**
 * Advanced Trip Planning: Itinerary Management
 */
function loadItinerary() {
    const saved = localStorage.getItem('tourist_guide_itinerary');
    if (saved) {
        try {
            tripItinerary = JSON.parse(saved);
        } catch (e) {
            tripItinerary = [];
        }
    }
    renderItinerary();
}

function saveItinerary() {
    localStorage.setItem('tourist_guide_itinerary', JSON.stringify(tripItinerary));
}

function renderItinerary() {
    const container = document.getElementById('itineraryContainer');
    const list = document.getElementById('itineraryList');
    if (!container || !list) return;

    if (tripItinerary.length > 0) {
        container.classList.remove('d-none');
    } else {
        container.classList.add('d-none');
    }

    const warning = document.getElementById('itineraryWarning');
    const fullRouteBtn = document.getElementById('openFullRouteBtn');
    if (warning && fullRouteBtn) {
        if (tripItinerary.length < 2) {
            warning.classList.remove('d-none');
            fullRouteBtn.setAttribute('disabled', 'true');
        } else {
            warning.classList.add('d-none');
            fullRouteBtn.removeAttribute('disabled');
        }
    }

    list.innerHTML = '';
    tripItinerary.forEach((stop, index) => {
        const item = document.createElement('div');
        item.className = `itinerary-stop card p-3 border-start border-4 shadow-sm mb-2 ${stop.visited ? 'border-success bg-light text-muted opacity-75' : 'border-primary bg-white'}`;

        // Render card content
        const nameEscaped = stop.name.replace(/'/g, "\\'");
        
        let timeTag = '';
        if (stop.duration) {
            timeTag = `<span class="badge bg-info text-white me-2"><i class="far fa-clock"></i> ${stop.duration} hr</span>`;
        }

        item.innerHTML = `
            <div class="d-flex justify-content-between align-items-center">
                <div class="flex-grow-1" style="cursor: pointer;" onclick="openMapsDirection(${stop.lat}, ${stop.lng})">
                    <h6 class="fw-bold mb-0 text-truncate" style="max-width: 200px; ${stop.visited ? 'text-decoration: line-through;' : ''}">${stop.visited ? '<i class="fas fa-check-circle text-success me-1"></i> ' : ''}${index + 1}. ${stop.name}</h6>
                    <div class="mt-1 d-flex align-items-center">
                        ${timeTag}
                        ${!stop.visited ? '<small class="text-primary"><i class="fas fa-location-arrow me-1"></i> Navigate via Maps</small>' : '<small class="text-muted">Visited</small>'}
                    </div>
                </div>
                <div class="d-flex gap-2 ms-2">
                    <button class="btn btn-sm ${stop.visited ? 'btn-success' : 'btn-outline-secondary'}" onclick="toggleVisited(${index})" title="${stop.visited ? 'Mark Unvisited' : 'Mark Visited'}">
                        ${stop.visited ? 'Done' : '<i class="fas fa-check"></i>'}
                    </button>
                    <button class="btn btn-sm btn-outline-danger px-2" onclick="removeStop(${index})" title="Remove Stop">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
            </div>
        `;
        list.appendChild(item);
    });
}

function addItineraryStop() {
    const input = document.getElementById('itinerary-input');
    const timeInput = document.getElementById('itinerary-time');
    const btn = document.getElementById('addStopBtn');
    if (!input || !input.value) return;

    const lat = input.getAttribute('data-lat');
    const lon = input.getAttribute('data-lon');
    const name = input.value;
    const duration = timeInput ? timeInput.value : null;

    if (!lat || !lon) {
        alert("Please select a specific location from the dropdown suggestions.");
        return;
    }

    tripItinerary.push({
        name: name,
        lat: parseFloat(lat),
        lng: parseFloat(lon),
        duration: duration ? parseFloat(duration) : null,
        visited: false
    });

    saveItinerary();
    renderItinerary();

    // Reset input
    input.value = '';
    if (timeInput) timeInput.value = '';
    input.removeAttribute('data-lat');
    input.removeAttribute('data-lon');
    btn.setAttribute('disabled', 'true');
}

function removeStop(index) {
    tripItinerary.splice(index, 1);
    saveItinerary();
    renderItinerary();
}

function toggleVisited(index) {
    tripItinerary[index].visited = !tripItinerary[index].visited;
    saveItinerary();
    renderItinerary();
}

function clearItinerary() {
    if (confirm("Are you sure you want to clear your current itinerary?")) {
        tripItinerary = [];
        saveItinerary();
        renderItinerary();
    }
}

window.optimizeItinerary = function() {
    if (tripItinerary.length < 2) return;
    
    // Nearest neighbor algorithm to minimize travel distance efficiently
    const originInput = document.getElementById('origin-input');
    let startPoint = null;
    if (originInput && originInput.hasAttribute('data-lat')) {
        startPoint = {
            lat: parseFloat(originInput.getAttribute('data-lat')),
            lng: parseFloat(originInput.getAttribute('data-lon'))
        };
    }

    let unvisited = tripItinerary.filter(s => !s.visited);
    let visited = tripItinerary.filter(s => s.visited);
    
    if (unvisited.length < 2) return;

    let optimized = [];
    let currentPos = startPoint || unvisited[0]; 

    if (!startPoint) {
        optimized.push(unvisited.shift());
    }

    while (unvisited.length > 0) {
        let nearestIdx = 0;
        let minDist = Infinity;
        
        for (let i = 0; i < unvisited.length; i++) {
            let dist = getDistanceFromLatLonInKm(currentPos.lat, currentPos.lng, unvisited[i].lat, unvisited[i].lng);
            if (dist < minDist) {
                minDist = dist;
                nearestIdx = i;
            }
        }
        
        currentPos = unvisited[nearestIdx];
        optimized.push(unvisited.splice(nearestIdx, 1)[0]);
    }

    tripItinerary = [...visited, ...optimized];
    saveItinerary();
    renderItinerary();
};

function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
    const R = 6371; 
    const dLat = (lat2-lat1) * (Math.PI/180);
    const dLon = (lon2-lon1) * (Math.PI/180); 
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * (Math.PI/180)) * Math.cos(lat2 * (Math.PI/180)) * 
        Math.sin(dLon/2) * Math.sin(dLon/2); 
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); 
    return R * c; 
}

window.openFullMapsRoute = function() {
    if (tripItinerary.length < 2) {
        alert("Please add at least 2 locations to generate a complete itinerary.");
        return;
    }
    
    const originInput = document.getElementById('origin-input');
    let originParam = '';
    if (originInput && originInput.hasAttribute('data-lat')) {
        originParam = `origin=${originInput.getAttribute('data-lat')},${originInput.getAttribute('data-lon')}&`;
    }

    let unvisited = tripItinerary.filter(s => !s.visited);
    if (unvisited.length === 0) return;

    let dest = unvisited[unvisited.length - 1]; 
    let destParam = `destination=${dest.lat},${dest.lng}`;
    
    let waypointsParam = '';
    if (unvisited.length > 1) {
        let wps = unvisited.slice(0, unvisited.length - 1).map(s => `${s.lat},${s.lng}`);
        waypointsParam = `&waypoints=${wps.join('|')}`;
    }

    const url = `https://www.google.com/maps/dir/?api=1&${originParam}${destParam}${waypointsParam}`;
    window.open(url, '_blank');
};

function openMapsDirection(lat, lng) {
    // Open Google Maps to get directions from current actual location to the destination using URL parameters
    const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    window.open(url, '_blank');
}

function playVoice(text) {
    if (!synth || !voiceActive) return;

    // Stop existing queue
    synth.cancel();

    voiceUtterance = new SpeechSynthesisUtterance(text);
    // Voice preferences (optional tuning)
    voiceUtterance.rate = 0.95;
    voiceUtterance.pitch = 1;

    synth.speak(voiceUtterance);
}

/**
 * Fetch/Save Data API Connectors
 */
function loadUserHistory() {
    fetch('/api/history')
        .then(res => res.json())
        .then(data => {
            const list = document.getElementById('historyList');
            if (!list) return;

            list.innerHTML = '';
            if (data.length === 0) {
                list.innerHTML = '<div class="text-muted small">No recent trips.</div>';
                return;
            }

            data.forEach(item => {
                const div = document.createElement('div');
                div.className = 'list-group-item list-group-item-action d-flex align-items-center py-2 px-0 border-0 bg-transparent place-item rounded px-2';
                // Timestamp to relative or short format
                const t = new Date(item.timestamp).toLocaleDateString();

                div.innerHTML = `
                    <div class="pe-3 text-muted"><i class="fas fa-history"></i></div>
                    <div class="flex-grow-1 overflow-hidden">
                        <h6 class="mb-0 fw-bold small text-truncate">${item.end_location}</h6>
                        <small class="text-muted d-block text-truncate">from ${item.start_location}</small>
                    </div>
                `;
                div.onclick = () => {
                    document.getElementById('origin-input').value = item.start_location;
                    document.getElementById('origin-input').removeAttribute('data-lat');
                    document.getElementById('origin-input').removeAttribute('data-lon');
                    document.getElementById('destination-input').value = item.end_location;
                    document.getElementById('destination-input').removeAttribute('data-lat');
                    document.getElementById('destination-input').removeAttribute('data-lon');
                    document.getElementById('calculateRouteBtn').removeAttribute('disabled');
                    calculateAndDisplayRoute();
                }
                list.appendChild(div);
            });
        });
}

function loadUserFavorites() {
    fetch('/api/favorites')
        .then(res => res.json())
        .then(data => {
            const list = document.getElementById('favoritesList');
            if (!list) return;

            list.innerHTML = '';
            if (data.length === 0) {
                list.innerHTML = '<div class="text-muted small">No saved places yet. Calculate a route and save the destination!</div>';
                return;
            }

            data.forEach(item => {
                const div = document.createElement('div');
                div.className = 'glass-panel p-2 d-flex align-items-center place-item mb-1';
                div.innerHTML = `
                    <div class="bg-primary bg-opacity-10 text-primary p-2 rounded me-3 text-center" style="width: 40px;">
                        <i class="fas fa-heart"></i>
                    </div>
                    <div class="flex-grow-1 overflow-hidden">
                        <h6 class="mb-0 fw-bold small text-truncate" style="cursor: pointer;" onclick="window.flyToPlace(${item.lat}, ${item.lng})">${item.place_name}</h6>
                        <a href="#" class="text-decoration-none small text-primary fw-medium" data-dir="${item.place_name}">Directions</a>
                    </div>
                `;

                const dfBtn = div.querySelector('a');
                dfBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    document.getElementById('destination-input').value = e.target.getAttribute('data-dir');
                    document.getElementById('destination-input').removeAttribute('data-lat');
                    document.getElementById('destination-input').removeAttribute('data-lon');
                    if (document.getElementById('origin-input').value === '') {
                        document.getElementById('origin-input').focus();
                    } else {
                        document.getElementById('calculateRouteBtn').removeAttribute('disabled');
                        calculateAndDisplayRoute();
                    }
                });
                list.appendChild(div);
            });
        });
}

function saveSearchHistory(origin, destination) {
    fetch('/api/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            start_location: origin,
            end_location: destination
        })
    }).then(() => loadUserHistory()); // Refresh sidebar
}

function saveFavoritePlace(name, lat, lng, btnRef) {
    const ogHtml = btnRef.innerHTML;
    btnRef.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving';
    btnRef.setAttribute('disabled', 'true');

    fetch('/api/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            place_name: name,
            lat: lat,
            lng: lng
        })
    })
        .then(res => res.json())
        .then(data => {
            btnRef.removeAttribute('disabled');
            if (data.success) {
                if (data.action === 'added') {
                    btnRef.classList.replace('btn-outline-danger', 'btn-danger');
                    btnRef.innerHTML = '<i class="fas fa-heart"></i> Saved!';
                } else {
                    btnRef.classList.replace('btn-danger', 'btn-outline-danger');
                    btnRef.innerHTML = '<i class="far fa-heart"></i> Removed';
                }
                loadUserFavorites(); // Refresh UI list
            }
        });
}

function resetDashboard() {
    if (routingLayer) {
        map.removeLayer(routingLayer);
        routingLayer = null;
    }
    clearMarkers();
    currentRouteSteps = [];
    routeEndPos = null;

    const originInput = document.getElementById('origin-input');
    const destInput = document.getElementById('destination-input');
    if (originInput) {
        originInput.value = '';
        originInput.removeAttribute('data-lat');
        originInput.removeAttribute('data-lon');
    }
    if (destInput) {
        destInput.value = '';
        destInput.removeAttribute('data-lat');
        destInput.removeAttribute('data-lon');
    }

    document.getElementById('calculateRouteBtn').setAttribute('disabled', 'true');

    document.getElementById('defaultState').classList.remove('d-none');
    document.getElementById('routeState').classList.add('d-none');
    document.getElementById('nearbyState').classList.add('d-none');

    const aiGuide = document.getElementById('aiGuideState');
    if (aiGuide) aiGuide.classList.add('d-none');

    document.getElementById('clearRouteBtn').style.display = 'none';

    const voiceFab = document.getElementById('voiceNavToggle');
    voiceFab.classList.add('d-none');
    if (voiceActive) toggleVoiceNavigation(); // turn off if active

    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (window._plannerInterval) window.clearInterval(window._plannerInterval);

    // Recentre
    if (map) {
        map.setView([40.7128, -74.0060], 13); // fallback NYC
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(pos => {
                map.setView([pos.coords.latitude, pos.coords.longitude], 13);
            });
        }
    }
}

/**
 * Universal flyTo animated helper for lists & UI clicks
 */
window.flyToPlace = function (lat, lng) {
    if (map) {
        map.flyTo([lat, lng], 16, {
            animate: true,
            duration: 1.5
        });
    }
};
