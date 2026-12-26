// AmneziaWG Web UI - Main Application JavaScript
class AmneziaApp {
    constructor() {
        this.socket = null;
        this.init();
        this.uptimeInterval = null;
        this.theme = localStorage.getItem('theme') || 'light';
    }

    init() {
        document.addEventListener('DOMContentLoaded', () => {
            console.log("AmneziaWG Web UI initializing...");
            this.initTheme();
            this.setupEventListeners();
            this.setupSocketIO();
            this.loadInitialData();
            this.loadDefaultISettings();
            this.createLogsSection();
        });
    }

    initTheme() {
        const themeToggle = this.getElement('themeToggle');
        if (themeToggle) {
            // Set initial theme
            document.documentElement.setAttribute('data-theme', this.theme);
            themeToggle.textContent = this.theme === 'dark' ? '☀️' : '🌙';
            
            // Toggle handler
            themeToggle.addEventListener('click', () => {
                this.theme = this.theme === 'light' ? 'dark' : 'light';
                document.documentElement.setAttribute('data-theme', this.theme);
                localStorage.setItem('theme', this.theme);
                themeToggle.textContent = this.theme === 'dark' ? '☀️' : '🌙';
                
                // No need for manual class toggling - CSS variables handle it
                // The status box will automatically update via CSS
            });
        }
    }

    // Utility function to safely get elements
    getElement(id) {
        const element = document.getElementById(id);
        if (!element) {
            console.warn(`Element with id '${id}' not found`);
        }
        return element;
    }

    toggleForm() {
        const container = this.getElement('serverFormContainer');
        const icon = this.getElement('toggleIcon');
        
        if (container && icon) {
            if (container.classList.contains('hidden')) {
                container.classList.remove('hidden');
                icon.textContent = '▲';
            } else {
                container.classList.add('hidden');
                icon.textContent = '▼';
            }
        }
    }

    setupEventListeners() {
        // Server form submission
        const serverForm = this.getElement('serverForm');
        if (serverForm) {
            serverForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.createServer();
            });
        }

        // Random parameters button
        const randomParamsBtn = this.getElement('randomParamsBtn');
        if (randomParamsBtn) {
            randomParamsBtn.addEventListener('click', () => {
                this.generateRandomParams();
            });
        }

        // Refresh IP button
        const refreshIpBtn = this.getElement('refreshIpBtn');
        if (refreshIpBtn) {
            refreshIpBtn.addEventListener('click', () => {
                this.refreshPublicIp();
            });
        }

        // Obfuscation toggle
        const obfuscationCheckbox = this.getElement('enableObfuscation');
        if (obfuscationCheckbox) {
            obfuscationCheckbox.addEventListener('change', (e) => {
                this.toggleObfuscationParams(e.target.checked);
            });
            // Initialize visibility
            this.toggleObfuscationParams(obfuscationCheckbox.checked);
        }

        const awg2Checkbox = this.getElement('enableAwg2');
        if (awg2Checkbox) {
            awg2Checkbox.addEventListener('change', (e) => {
                this.toggleAwg2Fields(e.target.checked);
            });
            this.toggleAwg2Fields(awg2Checkbox.checked);
        }

        const awg3Checkbox = this.getElement('enableAwg3');
        if (awg3Checkbox) {
            awg3Checkbox.addEventListener('change', (e) => {
                this.toggleAwg3Fields(e.target.checked);
                // Re-evaluate S3/S4 visibility (they are shared with AWG 2.0)
                const awg2Checked = this.getElement('enableAwg2')?.checked || false;
                this.toggleAwg2Fields(awg2Checked);
            });
            this.toggleAwg3Fields(awg3Checkbox.checked);
        }

        // Form validation listeners
        this.setupFormValidation();
        
        // Add toggle button listener
        const toggleBtn = this.getElement('toggleFormBtn');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                this.toggleForm();
            });
        }

        // Import/export listeners
        this.setupImportListeners();
    }

    setupFormValidation() {
        const nameElement = this.getElement('serverName');
        const portElement = this.getElement('serverPort');
        const subnetElement = this.getElement('serverSubnet');
        
        if (nameElement) {
            nameElement.addEventListener('input', () => {
                this.hideError('nameError');
            });
        }
        
        if (portElement) {
            portElement.addEventListener('input', () => {
                this.hideError('portError');
            });
        }
        
        if (subnetElement) {
            subnetElement.addEventListener('input', () => {
                this.hideError('subnetError');
            });
        }
    }

    hideError(errorId) {
        const errorElement = this.getElement(errorId);
        if (errorElement) {
            errorElement.classList.add('hidden');
        }
    }

    toggleObfuscationParams(show) {
        const obfuscationParams = this.getElement('obfuscationParams');
        if (obfuscationParams) {
            obfuscationParams.style.display = show ? 'block' : 'none';
        }
    }

    toggleAwg2Fields(show) {
        // S3/S4 are used by both AWG 2.0 and AWG 3.1 —
        // show them if either checkbox is enabled.
        const awg3 = this.getElement('enableAwg3')?.checked || false;
        const visible = show || awg3;

        const s3Field = document.getElementById('awg2FieldS3');
        const s4Field = document.getElementById('awg2FieldS4');
        if (s3Field) s3Field.style.display = visible ? 'block' : 'none';
        if (s4Field) s4Field.style.display = visible ? 'block' : 'none';
    }

    toggleAwg3Fields(show) {
        const container = document.getElementById('awg3Fields');
        if (container) {
            container.style.display = show ? 'block' : 'none';
        }
    }

    // ============ TRAFFIC METHODS ============

    updateTrafficDisplay(trafficData) {
        if (!trafficData) return;
        
        // Handle client traffic
        if (trafficData.client_traffic) {
            for (const serverId in trafficData.client_traffic) {
                if (trafficData.client_traffic.hasOwnProperty(serverId)) {
                    const clientsContainer = this.getElement(`clients-${serverId}`);
                    if (clientsContainer) {
                        const serverTraffic = trafficData.client_traffic[serverId];
                        
                        for (const clientId in serverTraffic) {
                            if (serverTraffic.hasOwnProperty(clientId)) {
                                const clientTrafficData = serverTraffic[clientId];
                                this.updateClientTrafficElement(clientId, clientTrafficData, clientsContainer);
                            }
                        }
                    }
                }
            }
        }
        
        // Handle server interface traffic
        if (trafficData.server_traffic) {
            for (const serverId in trafficData.server_traffic) {
                if (trafficData.server_traffic.hasOwnProperty(serverId)) {
                    this.updateServerTrafficElement(serverId, trafficData.server_traffic[serverId]);
                }
            }
        }
    }

    updateClientTrafficElement(clientId, clientData, container) {
        const clientElement = container.querySelector(`[data-client-id="${clientId}"]`);
        if (clientElement) {
            // Update traffic numbers
            const trafficSpan = clientElement.querySelector('.client-traffic');
            if (trafficSpan) {
                trafficSpan.innerHTML = `🔽 ${clientData.received} &nbsp; 🔼 ${clientData.sent}`;
            }
            
            // Update handshake
            const handshakeSpan = clientElement.querySelector('.client-handshake');
            if (handshakeSpan) {
                const handshakeDisplay = clientData.last_handshake !== 'Never'
                    ? `🕒 ${clientData.last_handshake}`
                    : '🕒 Never';
                handshakeSpan.innerHTML = handshakeDisplay;
                handshakeSpan.title = `Last Handshake: ${clientData.last_handshake}`;
            }
            
            // Update endpoint
            const endpointSpan = clientElement.querySelector('.client-endpoint');
            if (endpointSpan) {
                if (clientData.endpoint) {
                    endpointSpan.innerHTML = `🌐 ${clientData.endpoint}`;
                    endpointSpan.title = `Endpoint: ${clientData.endpoint}`;
                    endpointSpan.classList.remove('hidden');
                } else {
                    endpointSpan.classList.add('hidden');
                }
            }
        }
    }

    updateServerTrafficElement(serverId, trafficData) {
        const serverCard = document.querySelector(`[data-server-id="${serverId}"]`);
        if (serverCard && trafficData) {
            let trafficElement = serverCard.querySelector('.server-interface-traffic');
            if (!trafficElement) {
                const serverHeader = serverCard.querySelector('.flex.justify-between.items-center.mb-4 > div');
                if (serverHeader) {
                    const trafficDiv = document.createElement('div');
                    trafficDiv.className = 'server-interface-traffic text-xs text-gray-500 mt-1';
                    serverHeader.appendChild(trafficDiv);
                    trafficElement = trafficDiv;
                }
            }
            
            if (trafficElement) {
                trafficElement.innerHTML = `📡 Interface: 🔽 ${trafficData.rx} &nbsp; 🔼 ${trafficData.tx}`;
                trafficElement.title = `Interface RX: ${trafficData.rx}, TX: ${trafficData.tx}`;
            }
        }
    }

    loadAllServerTraffic() {
        fetch('/api/servers/traffic')
            .then(response => response.json())
            .then(trafficData => {
                for (const serverId in trafficData) {
                    if (trafficData.hasOwnProperty(serverId)) {
                        this.updateServerTrafficElement(serverId, trafficData[serverId]);
                    }
                }
            })
            .catch(error => {
                console.error('Error loading server traffic:', error);
            });
    }

    // Uptime loading method
    loadUptime() {
        fetch('/api/system/uptime')
            .then(response => response.json())
            .then(data => {
                const uptimeElement = this.getElement('uptimeDisplay');
                if (uptimeElement) {
                    uptimeElement.textContent = data.uptime;
                }
            })
            .catch(error => {
                console.error('Error loading uptime:', error);
            });
    }

    setupSocketIO() {
        // Get the current host and protocol
        const protocol = window.location.protocol;
        const hostname = window.location.hostname;
        const port = window.location.port;

        let socketUrl;
        if (port && port !== '' && port !== '80' && port !== '443') {
            // For custom ports, explicitly specify the URL with port
            socketUrl = `${protocol}//${hostname}:${port}`;
        } else {
            socketUrl = `${protocol}//${hostname}`;
        }

        this.socket = io(socketUrl, {
            path: '/socket.io',
            transports: ['polling', 'websocket'],  // Allow both for handshake
            upgrade: true,
            reconnection: true,
            reconnectionAttempts: Infinity,  // Keep trying forever
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000
        });

        this.socket.on('connect', () => {
            console.log("✅ Connected to server via WebSocket");
            this.updateStatus('Connected');
        });

        this.socket.on('disconnect', () => {
            console.log("❌ Disconnected from server");
            this.updateStatus('Disconnected');
        });

        this.socket.on('connect_error', (error) => {
            console.error("❌ WebSocket connection error:", error);
            this.updateStatus('Connection error - retrying...');
        });

        this.socket.on('status', (data) => {
            console.log("Status update:", data);
            if (data.public_ip) {
                this.updatePublicIp(data.public_ip);
            }
        });

        this.socket.on('server_status', (data) => {
            console.log("Server status update:", data);
            this.loadServers();
        });

        this.socket.on('traffic_update', (data) => {
            if (this.socket.connected) {
                this.updateTrafficDisplay(data);
            }
        });
    }

    updateStatus(message) {
        const statusElement = this.getElement('status');
        const indicatorElement = this.getElement('statusIndicator');
        
        if (statusElement) {
            statusElement.textContent = message;
        }
        
        // Update the colored indicator based on connection status
        if (indicatorElement) {
            // Remove all existing color classes
            indicatorElement.classList.remove('bg-green-500', 'bg-red-500', 'bg-gray-400', 'bg-yellow-500');
            
            if (message.includes('Connected')) {
                indicatorElement.classList.add('bg-green-500');
            } else if (message.includes('Disconnected')) {
                indicatorElement.classList.add('bg-red-500');
            } else if (message.includes('error') || message.includes('Error')) {
                indicatorElement.classList.add('bg-red-500');
            } else if (message.includes('retrying')) {
                indicatorElement.classList.add('bg-yellow-500');
            } else {
                indicatorElement.classList.add('bg-gray-400');
            }
        }
    }

    updatePublicIp(ip) {
        const publicIpElement = this.getElement('publicIp');
        if (publicIpElement) {
            publicIpElement.textContent = ip;
        }
    }

    refreshPublicIp() {
        fetch('/api/system/refresh-ip')
            .then(response => response.json())
            .then(data => {
                this.updatePublicIp(data.public_ip);
                this.loadServers();
            })
            .catch(error => {
                console.error('Error refreshing IP:', error);
            });
    }

    generateRandomParams() {
        // Generate random values within recommended ranges
        const jcElement = this.getElement('paramJc');
        const s1Element = this.getElement('paramS1');
        const s2Element = this.getElement('paramS2');
        const s3Element = this.getElement('paramS3');
        const s4Element = this.getElement('paramS4');
        const h1Element = this.getElement('paramH1');
        const h2Element = this.getElement('paramH2');
        const h3Element = this.getElement('paramH3');
        const h4Element = this.getElement('paramH4');
        
        if (jcElement) jcElement.value = Math.floor(Math.random() * 9) + 4; // 4-12
        if (s1Element) s1Element.value = Math.floor(Math.random() * 136) + 15; // 15-150
        if (s2Element) s2Element.value = Math.floor(Math.random() * 136) + 15; // 15-150
        if (s3Element) s3Element.value = Math.floor(Math.random() * (256 - 12 + 1)) + 12; // 12-256
        if (s4Element) s4Element.value = Math.floor(Math.random() * (32 - 12 + 1)) + 12;  // 12-32
        
        // Generate unique H values
        const hValues = new Set();
        while (hValues.size < 4) {
            hValues.add(Math.floor(Math.random() * 1000000) + 1000);
        }
        const hArray = Array.from(hValues);
        
        if (h1Element) h1Element.value = hArray[0];
        if (h2Element) h2Element.value = hArray[1];
        if (h3Element) h3Element.value = hArray[2];
        if (h4Element) h4Element.value = hArray[3];
    }

    showFormStatus(message, type) {
        const statusDiv = this.getElement('formStatus');
        if (statusDiv) {
            statusDiv.textContent = message;
            statusDiv.className = `text-sm mt-2 ${type === 'success' ? 'text-green-600' : 'text-red-600'}`;
            statusDiv.classList.remove('hidden');
            
            setTimeout(() => {
                statusDiv.classList.add('hidden');
            }, 5000);
        }
    }

    validateObfuscationParamsJS(params, mtu) {
        let errors = [];

        // Jmin < Jmax ≤ mtu
        if (!(params.Jmin < params.Jmax && params.Jmax <= mtu)) {
            errors.push(`Jmin (${params.Jmin}) must be less than Jmax (${params.Jmax}), and Jmax ≤ MTU (${mtu})`);
        }
        // Jmax > Jmin < mtu
        if (!(params.Jmax > params.Jmin && params.Jmin < mtu)) {
            errors.push(`Jmax (${params.Jmax}) must be greater than Jmin (${params.Jmin}), and Jmin < MTU (${mtu})`);
        }
        // S1 ≤ (mtu - 148) and in the range from 15 to 150
        if (!(params.S1 <= (mtu - 148) && params.S1 >= 15 && params.S1 <= 150)) {
            errors.push(`S1 (${params.S1}) must be in [15, 150] and ≤ (MTU - 148) (${mtu - 148})`);
        }
        // S2 ≤ (mtu - 92) and in the range from 15 to 150
        if (!(params.S2 <= (mtu - 92) && params.S2 >= 15 && params.S2 <= 150)) {
            errors.push(`S2 (${params.S2}) must be in [15, 150] and ≤ (MTU - 92) (${mtu - 92})`);
        }
        // S1 + 56 ≠ S2
        if (params.S1 + 56 === params.S2) {
            errors.push(`S1 + 56 (${params.S1 + 56}) must not equal S2 (${params.S2})`);
        }
        if (params.S3 !== undefined && params.S3 < 12) {
            errors.push(`S3 (${params.S3}) must be at least 12`);
        }
        if (params.S4 !== undefined && params.S4 < 12) {
            errors.push(`S4 (${params.S4}) must be at least 12`);
        }
        if (params.S4 > 32) {
            errors.push(`S4 (${params.S4}) must be in range [12, 32]`);
        }

        return errors;
    }

    validateForm() {
        let isValid = true;

        // Reset errors
        this.hideError('nameError');
        this.hideError('portError');
        this.hideError('subnetError');
        this.hideError('mtuError');
        this.hideError('dnsError');

        // Validate name
        const nameElement = this.getElement('serverName');
        const name = nameElement ? nameElement.value.trim() : '';
        if (!name) {
            this.showError('nameError', 'Server name is required');
            isValid = false;
        }

        // Validate port
        const portElement = this.getElement('serverPort');
        const port = portElement ? parseInt(portElement.value) : 0;
        if (!port || port < 1 || port > 65535) {
            this.showError('portError', 'Port must be between 1 and 65535');
            isValid = false;
        }

        // Validate subnet
        const subnetElement = this.getElement('serverSubnet');
        const subnet = subnetElement ? subnetElement.value : '';
        const subnetRegex = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/;
        if (!subnet || !subnetRegex.test(subnet)) {
            this.showError('subnetError', 'Valid subnet is required (e.g., 10.0.0.0/24)');
            isValid = false;
        }

        // Validate MTU
        const mtuElement = this.getElement('serverMTU');
        const mtu = mtuElement ? parseInt(mtuElement.value) : 0;
        if (!mtu || mtu < 1280 || mtu > 1440) {
            this.showError('mtuError', 'MTU must be between 1280 and 1440');
            isValid = false;
        }

        // Validate DNS
        const dnsElement = this.getElement('serverDNS');
        const dns = dnsElement ? dnsElement.value.trim() : '';
        const dnsServers = dns.split(',').map(s => s.trim()).filter(s => s);
        const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;

        if (!dns || dnsServers.length === 0) {
            this.showError('dnsError', 'At least one DNS server is required');
            isValid = false;
        } else {
            for (const dnsServer of dnsServers) {
                if (!ipRegex.test(dnsServer)) {
                    this.showError('dnsError', `Invalid DNS server IP: ${dnsServer}`);
                    isValid = false;
                    break;
                }
            }
        }

        return isValid;
    }

    // Add DNS input validation listener
    setupFormValidation() {
        const nameElement = this.getElement('serverName');
        const portElement = this.getElement('serverPort');
        const subnetElement = this.getElement('serverSubnet');
        const mtuElement = this.getElement('serverMTU');
        const dnsElement = this.getElement('serverDNS');

        if (nameElement) {
            nameElement.addEventListener('input', () => {
                this.hideError('nameError');
            });
        }

        if (portElement) {
            portElement.addEventListener('input', () => {
                this.hideError('portError');
            });
        }

        if (subnetElement) {
            subnetElement.addEventListener('input', () => {
                this.hideError('subnetError');
            });
        }

        if (mtuElement) {
            mtuElement.addEventListener('input', () => {
                this.hideError('mtuError');
            });
        }

        if (dnsElement) {
            dnsElement.addEventListener('input', () => {
                this.hideError('dnsError');
            });
        }
    }

    showError(errorId, message) {
        const errorElement = this.getElement(errorId);
        if (errorElement) {
            errorElement.textContent = message;
            errorElement.classList.remove('hidden');
        }
    }

    // ============ SERVER METHODS ============

    createServer() {
        console.log("Creating server...");

        if (!this.validateForm()) {
            console.log("Form validation failed");
            this.showFormStatus('Please fix the form errors above', 'error');
            return;
        }

        // Safely get form values with fallbacks
        const nameElement = this.getElement('serverName');
        const portElement = this.getElement('serverPort');
        const subnetElement = this.getElement('serverSubnet');
        const mtuElement = this.getElement('serverMTU');
        const dnsElement = this.getElement('serverDNS');
        const obfuscationElement = this.getElement('enableObfuscation');
        const awg2Element = this.getElement('enableAwg2');
        const autoStartElement = this.getElement('autoStart');
        const endpointElement = this.getElement('serverEndpoint');
        const awg3Element = this.getElement('enableAwg3');

        const formData = {
            name: nameElement ? nameElement.value.trim() : 'New Server',
            port: portElement ? parseInt(portElement.value) : 51820,
            subnet: subnetElement ? subnetElement.value : '10.0.0.0/24',
            mtu: mtuElement ? parseInt(mtuElement.value) : 1280,
            dns: dnsElement ? dnsElement.value.trim() : '8.8.8.8,1.1.1.1',
            obfuscation: obfuscationElement ? obfuscationElement.checked : true,
            awg2: awg2Element ? awg2Element.checked : true,
            auto_start: autoStartElement ? autoStartElement.checked : true,
            endpoint: endpointElement ? endpointElement.value.trim() : '',
            awg3: awg3Element ? awg3Element.checked : true,
            disable_cookies: this.getElement('paramDisableCookies')?.checked || false
        };

        console.log("Form data:", formData);

        // Add obfuscation parameters if enabled
        if (formData.obfuscation) {
            // --- Base params (common to AWG 1.0 / 2.0 / 3.1) ---
            formData.obfuscation_params = {
                Jc:   parseInt(this.getElement('paramJc')?.value   || '8'),
                Jmin: parseInt(this.getElement('paramJmin')?.value || '8'),
                Jmax: parseInt(this.getElement('paramJmax')?.value || '80'),
                S1:   parseInt(this.getElement('paramS1')?.value   || '50'),
                S2:   parseInt(this.getElement('paramS2')?.value   || '60'),
            };

            if (formData.awg2 || formData.awg3) {
                // --- AWG 2.0+ : ranged H1-H4, S3/S4, low min-S enforcement ---
                Object.assign(formData.obfuscation_params, {
                    S3: parseInt(this.getElement('paramS3')?.value || '12'),
                    S4: parseInt(this.getElement('paramS4')?.value || '12'),
                    // H1-H4 as strings to support ranges
                    H1: this.getElement('paramH1')?.value || '1000-1999',
                    H2: this.getElement('paramH2')?.value || '2000-2999',
                    H3: this.getElement('paramH3')?.value || '3000-3999',
                    H4: this.getElement('paramH4')?.value || '4000-4999',
                });
            } else {
                // --- Legacy AWG 1.0 : fixed H1-H4, no S3/S4 ---
                Object.assign(formData.obfuscation_params, {
                    H1: this.getElement('paramH1')?.value || '1000',
                    H2: this.getElement('paramH2')?.value || '2000',
                    H3: this.getElement('paramH3')?.value || '3000',
                    H4: this.getElement('paramH4')?.value || '4000',
                });
            }

            if (formData.awg3) {
                // --- AWG 3.1 only ---
                Object.assign(formData.obfuscation_params, {
                    HeaderProtectionKey:     this.getElement('paramHeaderProtectionKey')?.value || '',
                    ContentPaddingAddition:  this.getElement('paramContentPaddingAddition')?.value || '10-50',
                    RandomTrailers:          this.getElement('paramRandomTrailers')?.checked ? 'on' : 'off',
                    RekeyAfterTime:          this.getElement('paramRekeyAfterTime')?.value || '1200-1800',
                    RekeyTimeout:            this.getElement('paramRekeyTimeout')?.value || '10-25',
                    KeepaliveTimeout:        this.getElement('paramKeepaliveTimeout')?.value || '20-40',
                });
            }

            const obfErrors = this.validateObfuscationParamsJS(formData.obfuscation_params, formData.mtu);
            if (obfErrors.length > 0) {
                // You can display all errors in a single error element, or one by one
                this.showError('obfuscationError', obfErrors.join(' '));
                return;
            } else {
                this.hideError('obfuscationError');
            }
        }

        // Disable button and show loading
        this.setCreateButtonState(true);

        fetch('/api/servers', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                },
            body: JSON.stringify(formData)
        })
        .then(response => {
            console.log("Response received:", response.status);
            if (!response.ok) {
                return response.json().then(err => {
                    throw new Error(err.error || `HTTP ${response.status}`);
                });
            }
            return response.json();
        })
        .then(server => {
            console.log("Server created successfully:", server);
            this.showFormStatus(`Server "${server.name}" created successfully!`, 'success');

            // Reset form
            const serverForm = this.getElement('serverForm');
            if (serverForm) serverForm.reset();

            this.loadServers();
        })
        .catch(error => {
            console.error('Error creating server:', error);
            this.showFormStatus('Error creating server: ' + error.message, 'error');
        })
        .finally(() => {
            // Re-enable button
            this.setCreateButtonState(false);
        });
    }

    setCreateButtonState(loading) {
        const createButton = this.getElement('createButton');
        if (createButton) {
            createButton.disabled = loading;
            createButton.textContent = loading ? 'Creating...' : 'Create Server';
            createButton.classList.toggle('opacity-50', loading);
        }
    }

    loadInitialData() {
        this.loadServers();
        this.loadPublicIp();
        this.loadUptime();
        
        // Update uptime every 10 seconds
        if (this.uptimeInterval) {
            clearInterval(this.uptimeInterval);
        }
        this.uptimeInterval = setInterval(() => this.loadUptime(), 10000);
    }

    loadPublicIp() {
        fetch('/api/system/status')
            .then(response => response.json())
            .then(data => {
                this.updatePublicIp(data.public_ip);
            })
            .catch(error => {
                console.error('Error loading public IP:', error);
            });
    }

    loadServers() {
        fetch('/api/servers')
            .then(response => response.json())
            .then(servers => {
                this.servers = servers; // Store for later use
                this.renderServers(servers);
            })
            .catch(error => {
                console.error('Error loading servers:', error);
                this.showServerError('Failed to load servers');
            });
    }

    renderServers(servers) {
        const serversList = this.getElement('serversList');
        if (!serversList) return;

        if (servers.length === 0) {
            serversList.innerHTML = `
                <div class="text-center py-8 text-gray-500">
                    No servers created yet. Create your first server above.
                </div>
            `;
            return;
        }

        serversList.innerHTML = servers.map(server => `
            <div class="bg-white rounded-lg shadow-md p-6" data-server-id="${server.id}">
                <div class="flex justify-between items-center mb-4">
                    <div>
                        <h3 class="text-lg font-semibold cursor-pointer select-none w-full" data-server-id="${server.id}"
                            onclick="amneziaApp.toggleServerCard(this.dataset.serverId)">${server.name}</h3>
                        <p class="text-sm text-gray-600">
                            ID: ${server.id} | Port: ${server.port} | Subnet: ${server.subnet}
                            ${server.obfuscation_enabled ? '| 🔒 Obfuscated' : ''}
                        </p>
                        <div class="server-interface-traffic text-xs text-gray-500 mt-1">
                            📡 Loading interface traffic...
                        </div>
                    </div>
                    <div class="flex items-center space-x-2">
                        <span class="px-3 py-1 rounded-full text-sm ${
                            server.status === 'running' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                        }">${server.status}</span>
                        <button onclick="amneziaApp.deleteServer('${server.id}')" class="text-red-500 hover:text-red-700">
                            🗑️ Delete
                        </button>
                        <button onclick="amneziaApp.toggleServerCard('${server.id}')"
                                class="text-gray-500 hover:text-gray-700 p-1 rounded"
                                title="Collapse/Expand">
                            <span data-toggle-icon="${server.id}" class="text-2xl leading-none">▼</span>
                        </button>
                    </div>
                </div>
                <div class="server-card-body" data-server-body="${server.id}">
                    <div class="space-x-2 mb-4">
                        <button onclick="amneziaApp.startServer('${server.id}')" class="bg-green-500 text-white px-3 py-1 rounded hover:bg-green-600">
                            Start
                        </button>
                        <button onclick="amneziaApp.stopServer('${server.id}')" class="bg-red-500 text-white px-3 py-1 rounded hover:bg-red-600">
                            Stop
                        </button>
                        <button onclick="amneziaApp.addClient('${server.id}')" class="bg-blue-500 text-white px-3 py-1 rounded hover:bg-blue-600">
                            Add Client
                        </button>
                        <button onclick="amneziaApp.showServerConfig('${server.id}')" class="bg-purple-500 text-white px-3 py-1 rounded hover:bg-purple-600">
                            Show Config
                        </button>
                        <button onclick="amneziaApp.exportServer('${server.id}')" class="bg-indigo-500 text-white px-3 py-1 rounded hover:bg-indigo-600">
                            📤 Export Server
                        </button>
                        <button onclick="amneziaApp.importClientToServer('${server.id}')" class="bg-teal-500 text-white px-3 py-1 rounded hover:bg-teal-600">
                            📥 Import Client
                        </button>
                    </div>
                    <div id="clients-${server.id}">
                        ${this.renderServerClients(server.id, server.clients || [])}
                    </div>
                </div>
            </div>
        `).join('');
        this.applyCollapsedState();

        // Load clients for each server
        servers.forEach(server => {
            this.loadServerClients(server.id);
        });
        
        // Load initial server interface traffic
        this.loadAllServerTraffic();
    }

    escapeJSString(str) {
        if (!str) return '';
        return str
            .replace(/\\/g, '\\\\')  // Escape backslashes
            .replace(/'/g, "\\'")    // Escape single quotes
            .replace(/"/g, '\\"')    // Escape double quotes
            .replace(/\n/g, '\\n')   // Escape newlines
            .replace(/\r/g, '\\r')   // Escape carriage returns
            .replace(/\t/g, '\\t');  // Escape tabs
    }

    showServerError(message) {
        const serversList = this.getElement('serversList');
        if (serversList) {
            serversList.innerHTML = `
                <div class="text-center py-8 text-red-500">
                    ${message}
                </div>
            `;
        }
    }

    // Server management methods
    deleteServer(serverId) {
        if (confirm('Are you sure you want to delete this server and all its clients?')) {
            fetch(`/api/servers/${serverId}`, { method: 'DELETE' })
                .then(() => this.loadServers())
                .catch(error => {
                    console.error('Error deleting server:', error);
                    alert('Error deleting server: ' + error.message);
                });
        }
    }

    startServer(serverId) {
        fetch(`/api/servers/${serverId}/start`, { method: 'POST' })
            .then(() => this.loadServers())
            .catch(error => {
                console.error('Error starting server:', error);
                alert('Error starting server: ' + error.message);
            });
    }

    stopServer(serverId) {
        fetch(`/api/servers/${serverId}/stop`, { method: 'POST' })
            .then(() => this.loadServers())
            .catch(error => {
                console.error('Error stopping server:', error);
                alert('Error stopping server: ' + error.message);
            });
    }

    showServerConfig(serverId) {
        fetch(`/api/servers/${serverId}/info`)
            .then(response => response.json())
            .then(serverInfo => {
                this.displayServerConfigModal(serverInfo);
            })
            .catch(error => {
                console.error('Error fetching server info:', error);
                alert('Error loading server configuration: ' + error.message);
            });
    }

    showRawServerConfig(serverId) {
        fetch(`/api/servers/${serverId}/config`)
            .then(response => response.json())
            .then(config => {
                this.displayRawConfigModal(config);
            })
            .catch(error => {
                console.error('Error fetching server config:', error);
                alert('Error loading server configuration: ' + error.message);
            });
    }

    downloadServerConfig(serverId) {
        window.open(`/api/servers/${serverId}/config/download`, '_blank');
    }

    displayServerConfigModal(serverInfo) {
        const modalHtml = `
            <div id="configModal" class="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
                <div class="relative top-20 mx-auto p-5 border w-11/12 md:w-3/4 lg:w-1/2 shadow-lg rounded-md bg-white">
                    <div class="mt-3">
                        <div class="flex justify-between items-center mb-4">
                            <h3 class="text-lg font-medium text-gray-900">Server Configuration: ${serverInfo.name}</h3>
                            <button onclick="amneziaApp.closeModal()" class="text-gray-400 hover:text-gray-600">
                                <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                                </svg>
                            </button>
                        </div>

                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                            <div class="bg-gray-50 p-3 rounded">
                                <h4 class="font-semibold text-sm text-gray-700 mb-2">Basic Information</h4>
                                <div class="space-y-1 text-sm">
                                    <div><span class="font-medium">Interface:</span> ${serverInfo.interface}</div>
                                    <div><span class="font-medium">Port:</span> ${serverInfo.port}</div>
                                    <div><span class="font-medium">Subnet:</span> ${serverInfo.subnet}</div>
                                    <div><span class="font-medium">Server IP:</span> ${serverInfo.server_ip}</div>
                                    <div><span class="font-medium">Public IP / Endpoint:</span> ${serverInfo.endpoint || serverInfo.public_ip}</div>
                                    <div><span class="font-medium">Status:</span>
                                        <span class="px-2 py-1 rounded-full text-xs ${
                                            serverInfo.status === 'running' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                                        }">${serverInfo.status}</span>
                                    </div>
                                </div>
                            </div>

                            <div class="bg-gray-50 p-3 rounded">
                                <h4 class="font-semibold text-sm text-gray-700 mb-2">Configuration</h4>
                                <div class="space-y-1 text-sm">
                                    <div><span class="font-medium">Protocol:</span> ${serverInfo.protocol}</div>
                                    <div><span class="font-medium">Obfuscation:</span> ${serverInfo.obfuscation_enabled ? 'Enabled' : 'Disabled'}</div>
                                    <div><span class="font-medium">Clients:</span> ${serverInfo.clients_count}</div>
                                    <div><span class="font-medium">DNS:</span> ${serverInfo.dns.join(', ')}</div>
                                    <div><span class="font-medium">MTU:</span> ${serverInfo.mtu}</div>
                                    <div class="truncate"><span class="font-medium">Public Key:</span>
                                        <span class="font-mono text-xs">${serverInfo.public_key}</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        ${serverInfo.obfuscation_enabled ? `
                        <div class="bg-blue-50 p-3 rounded mb-4">
                            <h4 class="font-semibold text-sm text-blue-700 mb-2">Obfuscation Parameters</h4>
                            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-xs">
                                ${Object.entries(serverInfo.obfuscation_params).map(([key, value]) => {
                                    const isLong = typeof value === 'string' && value.length > 20;
                                    return `
                                        <div class="text-center ${isLong ? 'col-span-2 sm:col-span-3 md:col-span-6' : ''}">
                                            <div class="font-medium">${key}</div>
                                            <div class="font-mono break-all ${isLong ? 'text-left' : ''}"
                                                title="${value}">${value}</div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                            ${serverInfo.disable_cookies ? `
                            <div class="text-xs mt-1">
                                <span class="font-medium">DisableCookies:</span> <span class="font-mono">1</span>
                            </div>` : ''}
                        </div>
                        ` : ''}

                        ${serverInfo.default_i_settings ? `
                        <div class="bg-purple-50 p-3 rounded mb-4">
                            <h4 class="font-semibold text-sm text-purple-700 mb-2">Default I-settings (AmneziaWG 1.5)</h4>
                            <div class="text-xs space-y-1">
                                <div class="flex items-start gap-2">
                                    <span class="font-medium shrink-0">I1:</span>
                                    <span class="font-mono break-all text-purple-800"
                                        title="${serverInfo.default_i_settings.i1 || ''}">
                                        ${serverInfo.default_i_settings.i1 || 'empty'}
                                    </span>
                                </div>
                                <div class="flex items-start gap-2">
                                    <span class="font-medium shrink-0">I2–I5: <span class="font-mono">empty</span> (no default)</span>
                                </div>
                            </div>
                            <p class="text-xs mt-2">
                                These defaults are used for new clients when "Apply I-settings" is enabled.
                            </p>
                        </div>
                        ` : ''}

                        <div class="mb-4">
                            <h4 class="font-semibold text-sm text-gray-700 mb-2">Configuration Preview</h4>
                            <pre class="bg-gray-800 text-green-400 p-3 rounded text-xs overflow-x-auto max-h-40 overflow-y-auto">${serverInfo.config_preview}</pre>
                        </div>

                        <div class="flex justify-end space-x-3 pt-4 border-t">
                            <button onclick="amneziaApp.showRawServerConfig('${serverInfo.id}')"
                                    class="bg-blue-500 text-white px-4 py-2 rounded text-sm hover:bg-blue-600">
                                View Full Config
                            </button>
                            <button onclick="amneziaApp.downloadServerConfig('${serverInfo.id}')"
                                    class="bg-green-500 text-white px-4 py-2 rounded text-sm hover:bg-green-600">
                                Download Config
                            </button>
                            <button onclick="amneziaApp.closeModal()"
                                    class="bg-gray-500 text-white px-4 py-2 rounded text-sm hover:bg-gray-600">
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }

    displayRawConfigModal(config) {
        // Encode the config for safe passing through HTML attribute
        const encodedConfig = encodeURIComponent(JSON.stringify(config));
        const modalHtml = `
            <div id="rawConfigModal" class="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
                <div class="relative top-10 mx-auto p-5 border w-11/12 md:w-3/4 lg:w-2/3 shadow-lg rounded-md bg-white">
                    <div class="mt-3">
                        <div class="flex justify-between items-center mb-4">
                            <h3 class="text-lg font-medium text-gray-900">Raw Configuration: ${config.server_name}</h3>
                            <button onclick="amneziaApp.closeModal()" class="text-gray-400 hover:text-gray-600">
                                <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                                </svg>
                            </button>
                        </div>

                        <div class="mb-4">
                            <div class="flex justify-between items-center mb-2">
                                <span class="text-sm text-gray-600">Config path: ${config.config_path}</span>
                                <button onclick="amneziaApp.copyToClipboard(decodeURIComponent('${encodedConfig}'))"
                                        class="bg-gray-500 text-white px-3 py-1 rounded text-xs hover:bg-gray-600">
                                    Copy JSON
                                </button>
                            </div>
                            <pre class="bg-gray-900 text-green-400 p-4 rounded text-sm overflow-x-auto max-h-96 overflow-y-auto">${config.config_content}</pre>
                        </div>

                        <div class="flex justify-end space-x-3 pt-4 border-t">
                            <button onclick="amneziaApp.downloadServerConfig('${config.server_id}')"
                                    class="bg-green-500 text-white px-4 py-2 rounded text-sm hover:bg-green-600">
                                Download Config
                            </button>
                            <button onclick="amneziaApp.closeModal()"
                                    class="bg-gray-500 text-white px-4 py-2 rounded text-sm hover:bg-gray-600">
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Close any existing modal first
        this.closeModal();
        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }

    closeModal() {
        const existingModal = document.getElementById('configModal') || document.getElementById('rawConfigModal');
        if (existingModal) {
            existingModal.remove();
        }
    }

    // Server display methods
    getCollapsedState() {
        try {
            return JSON.parse(localStorage.getItem('collapsedServers') || '{}');
        } catch { return {}; }
    }

    setCollapsedState(state) {
        localStorage.setItem('collapsedServers', JSON.stringify(state));
    }

    toggleServerCard(serverId) {
        const body = document.querySelector(`[data-server-body="${serverId}"]`);
        const icon = document.querySelector(`[data-toggle-icon="${serverId}"]`);
        if (!body) return;

        const collapsed = body.classList.toggle('hidden');
        if (icon) icon.textContent = collapsed ? '▲' : '▼';

        const state = this.getCollapsedState();
        if (collapsed) state[serverId] = true; else delete state[serverId];
        this.setCollapsedState(state);
    }

    applyCollapsedState() {
        const state = this.getCollapsedState();
        for (const serverId of Object.keys(state)) {
            const body = document.querySelector(`[data-server-body="${serverId}"]`);
            const icon = document.querySelector(`[data-toggle-icon="${serverId}"]`);
            if (body) body.classList.add('hidden');
            if (icon) icon.textContent = '▲';
        }
    }

    // ============ CLIENT METHODS ============

    renderServerClients(serverId, clients, traffic = {}) {
        if (clients.length === 0) {
            return '<p class="text-gray-500 text-sm">No clients yet.</p>';
        }
        
        return `
            <h4 class="font-medium mb-2">Clients (${clients.length}):</h4>
            <div class="space-y-2">
                ${clients.map(client => {
                    const clientData = traffic[client.id] || {
                        received: '0 B',
                        sent: '0 B',
                        last_handshake: 'Never',
                        endpoint: ''
                    };
                    const hasISettings = client.apply_i_settings || false;
                    const clientStatus = client.status || 'active';
                    
                    // Format handshake time for display
                    const handshakeDisplay = clientData.last_handshake !== 'Never'
                        ? `🕒 ${clientData.last_handshake}`
                        : '🕒 Never';
                    
                    // Status badge
                    const statusBadge = clientStatus === 'suspended'
                        ? '<span class="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full ml-2">Suspended</span>'
                        : '<span class="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full ml-2">Active</span>';
                    
                    // Format suspend date if it exists
                    let suspendDateHtml = '';
                    if (client.suspend_at) {
                        const suspendDate = new Date(client.suspend_at * 1000);
                        suspendDateHtml = `<span class="text-xs bg-red-100 text-red-800 px-2 py-1 rounded-full ml-2" title="Auto-suspend scheduled">⏰ ${suspendDate.toLocaleDateString()} ${suspendDate.toLocaleTimeString()}</span>`;
                    }
                    
                    return `
                    <div class="flex justify-between items-center bg-gray-50 p-3 rounded-lg hover:bg-gray-100 transition-colors duration-200 client-item"
                        data-client-id="${client.id}">
                        
                        <div class="flex items-center">
                            <div class="w-8 h-8 flex items-center justify-center bg-blue-100 text-blue-600 rounded-full mr-3">
                                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
                                </svg>
                            </div>
                            <div class="flex flex-col">
                                <div class="flex items-center space-x-2">
                                    <span class="font-medium">${this.escapeHtml(client.name)}</span>
                                    <span class="text-sm text-gray-600 ml-2">${client.client_ip}</span>
                                    ${hasISettings ? '<span class="text-xs bg-purple-100 text-purple-800 px-2 py-1 rounded-full ml-2">I1-5</span>' : ''}
                                    ${statusBadge}
                                    ${suspendDateHtml}
                                </div>
                                ${client.comment ? `<div class="text-xs text-gray-500 mt-1 break-words">${this.escapeHtml(client.comment)}</div>` : ''}
                                <div class="flex items-center space-x-4 mt-1">
                                    <span class="text-xs text-gray-500 client-traffic">
                                        🔽 ${clientData.received} &nbsp; 🔼 ${clientData.sent}
                                    </span>
                                    <span class="text-xs text-gray-500 client-handshake"
                                        title="Last Handshake: ${clientData.last_handshake}">
                                        🕒 ${clientData.last_handshake}
                                    </span>
                                    <span class="text-xs text-gray-500 client-endpoint ${!clientData.endpoint ? 'hidden' : ''}"
                                        title="Endpoint: ${clientData.endpoint || ''}">
                                        🌐 ${clientData.endpoint || ''}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div class="flex space-x-2">
                            <button onclick="event.stopPropagation(); amneziaApp.downloadClientConfig('${serverId}', '${client.id}')"
                                    class="bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-600 hover:to-blue-600 text-white p-1.5 rounded-lg transition-all duration-200 shadow hover:shadow-md flex items-center"
                                    title="Download Config">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                                        d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"/>
                                </svg>
                            </button>
                            <button onclick="amneziaApp.editClient('${serverId}', '${client.id}')"
                                    class="bg-gradient-to-r from-yellow-500 to-orange-500 hover:from-yellow-600 hover:to-orange-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 shadow hover:shadow-md flex items-center"
                                    title="Edit Client">
                                <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                                </svg>
                                Edit
                            </button>
                            <button onclick="amneziaApp.showClientQRCode('${serverId}', '${client.id}')"
                                    class="bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-600 hover:to-indigo-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 shadow hover:shadow-md flex items-center"
                                    title="Show Config & QR Code">
                                <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z"/>
                                </svg>
                                Config
                            </button>
                            ${clientStatus === 'suspended'
                                ? `<button onclick="amneziaApp.activateClient('${serverId}', '${client.id}')"
                                        class="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 shadow hover:shadow-md flex items-center"
                                        title="Activate Client">
                                    <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"/>
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                                    </svg>
                                    Activate
                                </button>`
                                : `<button onclick="amneziaApp.suspendClient('${serverId}', '${client.id}')"
                                        class="bg-gradient-to-r from-yellow-500 to-amber-500 hover:from-yellow-600 hover:to-amber-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 shadow hover:shadow-md flex items-center"
                                        title="Suspend Client">
                                    <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
                                    </svg>
                                    Suspend
                                </button>`
                            }
                            <button onclick="amneziaApp.deleteClient('${serverId}', '${client.id}')"
                                    class="bg-gradient-to-r from-red-500 to-pink-500 hover:from-red-600 hover:to-pink-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 shadow hover:shadow-md flex items-center">
                                <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                                </svg>
                                Delete
                            </button>
                        </div>
                    </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    loadServerClients(serverId) {
        Promise.all([
            fetch(`/api/servers/${serverId}/clients`).then(res => res.json()),
            fetch(`/api/servers/${serverId}/traffic`).then(res => res.ok ? res.json() : {})
        ]).then(([clients, traffic]) => {
            const clientsContainer = this.getElement(`clients-${serverId}`);
            if (clientsContainer) {
                clientsContainer.innerHTML = this.renderServerClients(serverId, clients, traffic);
            }
        }).catch(error => {
            console.error(`Error loading clients or traffic for server ${serverId}:`, error);
        });
    }

    deleteClient(serverId, clientId) {
        if (confirm('Are you sure you want to delete this client?')) {
            fetch(`/api/servers/${serverId}/clients/${clientId}`, { method: 'DELETE' })
                .then(() => this.loadServers())
                .catch(error => {
                    console.error('Error deleting client:', error);
                    alert('Error deleting client: ' + error.message);
                });
        }
    }

    showClientModal(serverId, client = null) {
        const modalTitle = client ? 'Edit Client' : 'Add New Client';
        const clientName = client ? client.name : '';
        const applyISettings = client ? (client.apply_i_settings || false) : false;
        const iSettings = client ? (client.i_settings || {}) : {};
        
        // Get default I values from server info
        fetch(`/api/servers/${serverId}/info`)
            .then(response => response.json())
            .then(serverInfo => {
                this.showClientModalWithDefaults(serverId, modalTitle, clientName, applyISettings, iSettings, serverInfo.default_i_settings || {}, client);
            })
            .catch(error => {
                console.error('Error fetching server info:', error);
                // Show modal without defaults if fetch fails
                this.showClientModalWithDefaults(serverId, modalTitle, clientName, applyISettings, iSettings, {}, client);
            });
    }

    showClientModalWithDefaults(serverId, modalTitle, clientName, applyISettings, iSettings, defaultISettings, client) {
        // Determine if this is edit mode
        const isEditMode = !!client;

        // Get current allowed_ips value
        const allowedIpsValue = client && client.allowed_ips ? client.allowed_ips : '0.0.0.0/0, ::/0';
        const clientComment = client && client.comment ? client.comment : '';
        
        // Format created_at if it exists
        let created_at_html = '';
        if (client && client.created_at) {
            const createdDate = new Date(client.created_at * 1000);
            created_at_html = `
                <div class="bg-gray-50 p-3 rounded-lg mb-4">
                    <div class="flex items-center justify-between">
                        <div>
                            <span class="text-xs text-gray-500">Created at:</span>
                            <span class="text-sm font-mono ml-2">${createdDate.toLocaleString()}</span>
                        </div>
                        <div class="text-xs text-gray-400">
                            ${Math.floor((Date.now() - createdDate) / (1000 * 60 * 60 * 24))} days ago
                        </div>
                    </div>
                </div>
            `;
        }
        
        // Format suspend_at if it exists
        let suspend_at_value = '';
        if (client && client.suspend_at) {
            const suspendDate = new Date(client.suspend_at * 1000);

            // Format the date in local time for the input field
            const year = suspendDate.getFullYear();
            const month = String(suspendDate.getMonth() + 1).padStart(2, '0'); // Month is zero-based
            const day = String(suspendDate.getDate()).padStart(2, '0');
            const hours = String(suspendDate.getHours()).padStart(2, '0');
            const minutes = String(suspendDate.getMinutes()).padStart(2, '0');

            // Combine into the format required by datetime-local: YYYY-MM-DDTHH:mm
            suspend_at_value = `${year}-${month}-${day}T${hours}:${minutes}`;
        }
        
        const modalHtml = `
            <div id="clientModal" class="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                <div class="relative p-8 border w-11/12 md:w-3/4 lg:w-2/3 xl:w-1/2 shadow-2xl rounded-2xl bg-white max-h-[90vh] overflow-y-auto">
                    <div class="flex flex-col">
                        <div class="flex justify-between items-center w-full mb-6">
                            <h3 class="text-xl font-bold text-gray-900">${modalTitle}</h3>
                            <button onclick="amneziaApp.closeClientModal()"
                                    class="text-gray-400 hover:text-gray-600 transition-colors duration-200 p-1 rounded-full hover:bg-gray-100">
                                <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                                </svg>
                            </button>
                        </div>
                        
                        ${created_at_html}
                        
                        <form id="clientForm" class="space-y-6">
                            <input type="hidden" id="serverId" value="${serverId}">
                            <input type="hidden" id="clientId" value="${client ? client.id : ''}">
                            
                            <div>
                                <label for="clientName" class="block text-sm font-medium text-gray-700 mb-2">
                                    Client Name
                                </label>
                                <input type="text" id="clientName" value="${this.escapeAttr(clientName)}"
                                    class="w-full px-4 py-3 border-2 border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                                    required>
                            </div>

                            <div>
                                <label for="clientComment" class="block text-sm font-medium text-gray-700 mb-2">
                                    Comment
                                </label>
                                <input type="text" id="clientComment" value="${this.escapeAttr(clientComment)}"
                                    class="w-full px-4 py-3 border-2 border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                                    placeholder="Optional comment">
                            </div>

                            <!-- AllowedIPs Field -->
                            <div>
                                <label for="allowedIps" class="block text-sm font-medium text-gray-700 mb-2">
                                    Allowed IPs (Client-side routing)
                                </label>
                                <input type="text" id="allowedIps" value="${allowedIpsValue.replace(/"/g, '&quot;')}"
                                    class="w-full px-4 py-3 border-2 border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                                    placeholder="0.0.0.0/0, ::/0">
                                <p class="text-xs text-gray-500 mt-1">
                                    Comma-separated list of IP ranges to route through the VPN.<br>
                                    Default: 0.0.0.0/0, ::/0 (all traffic)<br>
                                    Example: 10.0.0.0/24, 192.168.1.0/24
                                </p>
                            </div>
                            
                            <!-- Scheduled Suspension Section (only for edit mode) -->
                            ${isEditMode ? `
                            <div class="pt-4 border-t border-gray-200 flex items-center space-x-2">
                                <label for="suspendAt" class="block text-sm font-medium text-gray-700 mb-2 flex-1">
                                    Auto-suspend client at:
                                </label>
                                <button type="button" id="clearSuspendAt" onclick="document.getElementById('suspendAt').value = ''"
                                    class="px-3 py-1 text-sm bg-gray-200 rounded hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500">
                                    Reset
                                </button>
                            </div>
                            <input type="datetime-local" id="suspendAt" value="${suspend_at_value}"
                                class="w-full px-4 py-3 border-2 border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 mt-1">
                            <p class="text-xs text-gray-500 mt-1">
                                Client will be automatically suspended at the specified date/time.<br>
                                Leave empty to disable auto-suspension (still need to activate client after suspension).
                            </p>
                            ` : ''}

                            <div class="mt-3">
                                <div class="text-sm font-medium mb-1">DisableCookies (AWG 3.1):</div>
                                <label class="inline-flex items-center mr-3 text-sm">
                                    <input type="radio" name="editClientDisableCookies" value="inherit" class="mr-1">
                                    Inherit from server
                                </label>
                                <label class="inline-flex items-center mr-3 text-sm">
                                    <input type="radio" name="editClientDisableCookies" value="true" class="mr-1">
                                    Enabled
                                </label>
                                <label class="inline-flex items-center text-sm">
                                    <input type="radio" name="editClientDisableCookies" value="false" class="mr-1">
                                    Disabled
                                </label>
                            </div>
                            
                            <div class="pt-4 border-t border-gray-200">
                                <div class="flex items-center mb-4">
                                    <input type="checkbox" id="applyISettings"
                                        ${applyISettings ? 'checked' : ''}
                                        class="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500">
                                    <label for="applyISettings" class="ml-3 block text-sm font-medium text-gray-700">
                                        Apply I-settings (AmneziaWG 1.5 protocol)
                                    </label>
                                </div>
                                <p class="text-sm text-gray-500 mb-4">
                                    Enable I1-I5 protocol settings for this client. If left empty, server defaults will be used.
                                </p>
                                
                                <div id="iSettingsSection" style="display: ${applyISettings ? 'block' : 'none'};"
                                    class="mt-4 p-4 bg-gray-50 rounded-lg border border-gray-200 space-y-4">
                                    <h4 class="text-sm font-medium text-gray-700 mb-3">I-settings (Optional - override server defaults)</h4>
                                    
                                    <div>
                                        <label for="i1" class="block text-sm font-medium text-gray-700 mb-1">
                                            I1 (Required if using I-settings):
                                        </label>
                                        <input type="text" id="i1" value="${iSettings.i1 || ''}"
                                            class="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                                            placeholder="${defaultISettings.i1 ? 'Server default: ' + defaultISettings.i1.substring(0, 50) + '...' : 'Leave empty to skip'}">
                                        <p class="text-xs text-gray-500 mt-1">
                                            If I1 is empty, all I-settings will be ignored.
                                        </p>
                                    </div>
                                    
                                    <div>
                                        <label for="i2" class="block text-sm font-medium text-gray-700 mb-1">
                                            I2 (Optional):
                                        </label>
                                        <input type="text" id="i2" value="${iSettings.i2 || ''}"
                                            class="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                                            placeholder="${defaultISettings.i2 ? 'Server default: ' + defaultISettings.i2.substring(0, 50) + '...' : 'Leave empty to skip'}">
                                    </div>
                                    
                                    <div>
                                        <label for="i3" class="block text-sm font-medium text-gray-700 mb-1">
                                            I3 (Optional):
                                        </label>
                                        <input type="text" id="i3" value="${iSettings.i3 || ''}"
                                            class="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                                            placeholder="${defaultISettings.i3 ? 'Server default: ' + defaultISettings.i3.substring(0, 50) + '...' : 'Leave empty to skip'}">
                                    </div>
                                    
                                    <div>
                                        <label for="i4" class="block text-sm font-medium text-gray-700 mb-1">
                                            I4 (Optional):
                                        </label>
                                        <input type="text" id="i4" value="${iSettings.i4 || ''}"
                                            class="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                                            placeholder="${defaultISettings.i4 ? 'Server default: ' + defaultISettings.i4.substring(0, 50) + '...' : 'Leave empty to skip'}">
                                    </div>
                                    
                                    <div>
                                        <label for="i5" class="block text-sm font-medium text-gray-700 mb-1">
                                            I5 (Optional):
                                        </label>
                                        <input type="text" id="i5" value="${iSettings.i5 || ''}"
                                            class="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                                            placeholder="${defaultISettings.i5 ? 'Server default: ' + defaultISettings.i5.substring(0, 50) + '...' : 'Leave empty to skip'}">
                                    </div>
                                    
                                    <div class="p-3 bg-blue-50 border border-blue-200 rounded-md">
                                        <p class="text-xs text-blue-700">
                                            <strong>Note:</strong> I-settings are client-only parameters. Empty values are omitted from generated configs.<br>
                                            If config becomes too large for QR code, use "Download Config File" instead.
                                        </p>
                                    </div>
                                </div>
                            </div>
                            
                            <div class="flex justify-end space-x-4 w-full pt-6 border-t border-gray-200">
                                <button type="button" onclick="amneziaApp.closeClientModal()"
                                        class="bg-gray-500 text-white px-6 py-3 rounded-xl text-sm font-medium hover:bg-gray-600 transition-colors duration-200">
                                    Cancel
                                </button>
                                <button type="submit"
                                        class="bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white px-6 py-3 rounded-xl text-sm font-medium transition-all duration-200 shadow hover:shadow-lg">
                                    ${client ? 'Update Client' : 'Add Client'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>
        `;

        // Close any existing modal first
        this.closeClientModal();
        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // Init DisableCookies radios (tri-state: null | true | false)
        const dcVal = client ? client.disable_cookies : null;
        document.querySelectorAll('input[name="editClientDisableCookies"]').forEach(r => {
            if (dcVal === null || dcVal === undefined) {
                r.checked = (r.value === 'inherit');
            } else {
                r.checked = (r.value === String(dcVal));
            }
        });
        
        // Setup form submission
        const form = document.getElementById('clientForm');
        if (form) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                this.saveClient();
            });
        }
        
        // Setup I-settings toggle
        const applyISettingsCheckbox = document.getElementById('applyISettings');
        if (applyISettingsCheckbox) {
            applyISettingsCheckbox.addEventListener('change', (e) => {
                const iSettingsSection = document.getElementById('iSettingsSection');
                if (iSettingsSection) {
                    iSettingsSection.style.display = e.target.checked ? 'block' : 'none';
                }
            });
        }
    }

    closeClientModal() {
        const existingModal = document.getElementById('clientModal');
        if (existingModal) {
            existingModal.remove();
        }
    }

    saveClient() {
        const serverId = document.getElementById('serverId').value;
        const clientId = document.getElementById('clientId').value;
        const clientName = document.getElementById('clientName').value.trim();
        const clientComment = document.getElementById('clientComment').value.trim();
        const applyISettings = document.getElementById('applyISettings').checked;
        const allowedIps = document.getElementById('allowedIps').value.trim();
        
        if (!clientName) {
            this.showTempMessage('Client name is required', 'error');
            return;
        }

        const data = {
            name: clientName,
            comment: clientComment,
            apply_i_settings: applyISettings,
            allowed_ips: allowedIps || '0.0.0.0/0, ::/0'
        };

        // Collect I-settings if checkbox is checked
        if (applyISettings) {
            const iSettings = {};
            for (let i = 1; i <= 5; i++) {
                const input = document.getElementById(`i${i}`);
                if (input) {
                    const value = input.value.trim();
                    if (value) {
                        iSettings[`i${i}`] = value;
                    }
                }
            }
            data.i_settings = iSettings;
        }

        console.log('Saving client with data:', data);
        
        let url, method;
        
        // Update existing client
        if (clientId) {
            fetch(`/api/servers/${serverId}/clients/${clientId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: clientName,
                    comment: clientComment
                })
            })
            .then(response => {
                if (!response.ok) {
                    return response.json().then(err => {
                        throw new Error(err.error || 'Failed to update client');
                    });
                }
                return response.json();
            })
            .then(() => {
                const allowedIpsData = {
                    allowed_ips: allowedIps || '0.0.0.0/0, ::/0'
                };

                return fetch(`/api/servers/${serverId}/clients/${clientId}/allowed-ips`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(allowedIpsData)
                });
            })
            .then(response => {
                if (!response.ok) {
                    throw new Error('Failed to update AllowedIPs');
                }
                return response.json();
            })
            .then(() => {
                // Then update I-settings
                return fetch(`/api/servers/${serverId}/clients/${clientId}/i-settings`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        apply_i_settings: applyISettings,
                        i_settings: data.i_settings || {}
                    })
                });
            })
            .then(response => {
                if (!response.ok) {
                    throw new Error('Failed to update I-settings');
                }
                return response.json();
            })
            .then(() => {
                // Then save DisableCookies (tri-state: null | true | false)
                const dcChecked = document.querySelector('input[name="editClientDisableCookies"]:checked');
                let dcPayload = null;
                if (dcChecked && dcChecked.value !== 'inherit') {
                    dcPayload = dcChecked.value === 'true';
                }
                return fetch(`/api/servers/${serverId}/clients/${clientId}/disable-cookies`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ disable_cookies: dcPayload })
                });
            })
            .then(response => {
                if (!response.ok) {
                    throw new Error('Failed to update DisableCookies');
                }
                return response.json();
            })
            .then(() => {
                // Then save suspension time if set
                const suspendAtInput = document.getElementById('suspendAt');
                if (suspendAtInput) {
                    const suspendAtLocal = suspendAtInput.value; // e.g. "2026-03-30T02:58"
                    let suspendAtUTC = null;

                    if (suspendAtLocal) {
                        const [datePart, timePart] = suspendAtLocal.split('T');
                        const [year, month, day] = datePart.split('-').map(Number);
                        const [hour, minute] = timePart.split(':').map(Number);
                        const localDate = new Date(year, month - 1, day, hour, minute);
                        suspendAtUTC = localDate.toISOString();
                    }

                    return fetch(`/api/servers/${serverId}/clients/${clientId}/suspend-time`, {
                        method: 'PUT',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({ suspend_at: suspendAtUTC || null })
                    });
                }
                return null;
            })
            .then(() => {
                this.showTempMessage('Client updated successfully!', 'success');
                this.closeClientModal();
                this.loadServers();
            })
            .catch(error => {
                console.error('Error saving client:', error);
                this.showTempMessage(`Error saving client: ${error.message}`, 'error');
            });
        } else {
            // Create new client
            url = `/api/servers/${serverId}/clients`;
            method = 'POST';

            fetch(url, {
                method: method,
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(data)
            })
            .then(response => response.json())
            .then(result => {
                if (result.error) {
                    throw new Error(result.error);
                }

                // New client was created; apply DisableCookies override if user selected one.
                // Backend creates client with disable_cookies = null (inherit);
                // if the user explicitly chose Enabled/Disabled, push it now.
                const dcChecked = document.querySelector('input[name="editClientDisableCookies"]:checked');
                const newClientId = result.client?.id;
                if (newClientId && dcChecked && dcChecked.value !== 'inherit') {
                    const dcPayload = dcChecked.value === 'true';
                    return fetch(`/api/servers/${serverId}/clients/${newClientId}/disable-cookies`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ disable_cookies: dcPayload })
                    }).then(() => result);
                }
                return result;
            })
            .then(() => {
                this.showTempMessage('Client added successfully!', 'success');
                this.closeClientModal();
                this.loadServers();
            })
            .catch(error => {
                console.error('Error saving client:', error);
                this.showTempMessage(`Error saving client: ${error.message}`, 'error');
            });
        }
    }

    addClient(serverId) {
        this.showClientModal(serverId, null);
    }

    editClient(serverId, clientId) {
        // Find the client in the loaded servers data
        const server = this.servers?.find(s => s.id === serverId);
        if (server) {
            const client = server.clients?.find(c => c.id === clientId);
            if (client) {
                this.showClientModal(serverId, client);
                return;
            }
        }
        
        // If not found in loaded data, fetch it
        fetch(`/api/servers/${serverId}/info`)
            .then(response => response.json())
            .then(serverInfo => {
                const client = serverInfo.clients?.find(c => c.id === clientId);
                if (client) {
                    this.showClientModal(serverId, client);
                } else {
                    this.showTempMessage('Client not found', 'error');
                }
            })
            .catch(error => {
                console.error('Error fetching client:', error);
                this.showTempMessage('Error loading client: ' + error.message, 'error');
            });
    }

    suspendClient(serverId, clientId) {
        if (confirm('Are you sure you want to suspend this client? The client will lose connection until reactivated.')) {
            fetch(`/api/servers/${serverId}/clients/${clientId}/suspend`, {
                method: 'POST'
            })
            .then(response => response.json())
            .then(data => {
                if (data.error) {
                    throw new Error(data.error);
                }
                this.showTempMessage('Client suspended successfully', 'success');
                this.loadServers();
            })
            .catch(error => {
                console.error('Error suspending client:', error);
                alert('Error suspending client: ' + error.message);
            });
        }
    }

    activateClient(serverId, clientId) {
        if (confirm('Are you sure you want to activate this suspended client?')) {
            fetch(`/api/servers/${serverId}/clients/${clientId}/activate`, {
                method: 'POST'
            })
            .then(response => response.json())
            .then(data => {
                if (data.error) {
                    throw new Error(data.error);
                }
                this.showTempMessage('Client activated successfully', 'success');
                this.loadServers();
            })
            .catch(error => {
                console.error('Error activating client:', error);
                alert('Error activating client: ' + error.message);
            });
        }
    }

    loadDefaultISettings() {
        fetch('/api/default-i-settings')
            .then(response => response.json())
            .then(data => {
                this.defaultISettings = data;
            })
            .catch(error => {
                console.error('Error loading default I-settings:', error);
                this.defaultISettings = {};
            });
    }

    downloadClientConfig(serverId, clientId) {
        window.open(`/api/servers/${serverId}/clients/${clientId}/config`, '_blank');
    }

    showClientQRCode(serverId, clientId, clientName = null) {
        const server = this.servers?.find(s => s.id === serverId);
        const client = server?.clients?.find(c => c.id === clientId);
        const resolvedClientName = client ? client.name : (clientName || clientId);
        const clientNameJs = this.escapeJSString(resolvedClientName);
        const serverName = server ? server.name : serverId;
        const serverNameJs = this.escapeJSString(serverName);
        const modalHtml = `
            <div id="qrModal" class="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                <div class="relative p-8 border w-11/12 md:w-3/4 lg:w-2/3 xl:w-1/2 shadow-2xl rounded-2xl bg-white">
                    <div class="flex flex-col">
                        <div class="flex justify-between items-center w-full mb-6">
                            <h3 class="text-xl font-bold text-gray-900">QR Code for ${this.escapeHtml(resolvedClientName)}</h3>
                            <button onclick="amneziaApp.closeQRModal()"
                                    class="text-gray-400 hover:text-gray-600 transition-colors duration-200 p-1 rounded-full hover:bg-gray-100">
                                <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                                </svg>
                            </button>
                        </div>
                        
                        <!-- Date Information Section -->
                        <div id="dateInfo" class="mb-4 p-4 bg-gray-50 rounded-lg border border-gray-200">
                            <div class="flex justify-between items-center">
                                <div class="text-sm">
                                    <span class="font-medium text-gray-700">Created:</span>
                                    <span id="createdAt" class="text-gray-600 ml-2">Loading...</span>
                                </div>
                                <div class="text-sm">
                                    <span class="font-medium text-gray-700">Auto-suspend:</span>
                                    <span id="suspendAt" class="text-gray-600 ml-2">Not set</span>
                                </div>
                            </div>
                        </div>
                        
                        <!-- QR Too Large Warning -->
                        <div id="qrTooLargeWarning" class="mb-4 p-4 bg-yellow-50 border-l-4 border-yellow-400 hidden">
                            <div class="flex">
                                <div class="flex-shrink-0">
                                    <svg class="h-5 w-5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                                        <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd" />
                                    </svg>
                                </div>
                                <div class="ml-3">
                                    <p class="text-sm text-yellow-700">
                                        <strong>Config too large for QR code!</strong><br>
                                        The configuration exceeds QR code capacity. Please use "Download Config File" instead.
                                    </p>
                                </div>
                            </div>
                        </div>
                        
                        <div class="flex flex-col lg:flex-row gap-8 mb-6">
                            <!-- Left side: QR Code -->
                            <div class="lg:w-2/5">
                                <div id="qrCodeContainer" class="bg-white p-6 rounded-xl border-2 border-gray-100 shadow-inner">
                                    <div id="qrcode" class="flex justify-center mb-4"></div>
                                    <p id="qrCodeText" class="text-center text-sm text-gray-500">Scan with AmneziaWG / AmneziaVPN app</p>
                                </div>
                                <!-- Download QR Code button outside the box -->
                                <div class="mt-4 text-center">
                                    <button onclick="amneziaApp.downloadQRCode('${clientNameJs}', '${serverNameJs}')"
                                            id="downloadQRBtn"
                                            class="inline-flex items-center bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 shadow hover:shadow-lg transform hover:-translate-y-0.5">
                                        <svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                                        </svg>
                                        Download QR Code Image
                                    </button>
                                </div>
                            </div>
                            
                            <!-- Right side: Configuration Text -->
                            <div class="lg:w-3/5">
                                <div class="mb-4">
                                    <div class="flex items-center justify-between mb-2">
                                        <label class="block text-sm font-medium text-gray-700">Configuration preview</label>
                                        <div class="flex space-x-2">
                                            <button onclick="amneziaApp.toggleConfigView()"
                                                    class="text-blue-500 hover:text-blue-700 text-sm font-medium px-3 py-1.5 rounded-lg border border-blue-200 hover:bg-blue-50 transition-colors duration-200">
                                                Toggle View
                                            </button>
                                            <button onclick="amneziaApp.copyConfigText()"
                                                    class="bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white px-4 py-1.5 rounded-lg text-sm font-medium transition-colors duration-200 shadow hover:shadow-md">
                                                Copy Config
                                            </button>
                                        </div>
                                    </div>
                                    <textarea id="configText" rows="12"
                                        class="w-full px-4 py-3 border-2 border-gray-200 rounded-xl text-sm font-mono bg-gray-50 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                                        readonly
                                        placeholder="Loading configuration..."></textarea>
                                    <div class="flex justify-between items-center mt-3">
                                        <span id="configType" class="text-xs font-medium text-blue-500">Clean Config</span>
                                        <span id="configLength" class="text-xs text-gray-500"></span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        
                        <div class="flex justify-end space-x-4 w-full pt-6 border-t border-gray-200">
                            <button onclick="amneziaApp.exportClient('${serverId}', '${clientId}')"
                                    class="bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 text-white px-6 py-3 rounded-xl text-sm font-medium transition-all duration-200 shadow hover:shadow-lg transform hover:-translate-y-0.5">
                                <svg class="w-5 h-5 inline mr-2 -mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                                </svg>
                                Export Client (JSON)
                            </button>
                            <button onclick="amneziaApp.downloadClientConfig('${serverId}', '${clientId}')"
                                    class="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white px-6 py-3 rounded-xl text-sm font-medium transition-all duration-200 shadow hover:shadow-lg transform hover:-translate-y-0.5">
                                <svg class="w-5 h-5 inline mr-2 -mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
                                </svg>
                                Download Config File (.conf)
                            </button>
                            <button onclick="amneziaApp.closeQRModal()"
                                    class="bg-gradient-to-r from-gray-500 to-gray-600 hover:from-gray-600 hover:to-gray-700 text-white px-6 py-3 rounded-xl text-sm font-medium transition-all duration-200 shadow hover:shadow-lg">
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Close any existing modal first
        this.closeQRModal();
        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // Store references
        this.qrServerId = serverId;
        this.qrClientId = clientId;
        this.qrClientName = resolvedClientName;

        // Fetch client config and generate QR code
        this.fetchAndGenerateQRCode();
    }

    closeQRModal() {
        const existingModal = document.getElementById('qrModal');
        if (existingModal) {
            existingModal.remove();
        }
    }

    async fetchAndGenerateQRCode() {
        try {
            const configBothUrl = `/api/servers/${this.qrServerId}/clients/${this.qrClientId}/config-both`;
            const response = await fetch(configBothUrl);
            
            if (response.ok) {
                const data = await response.json();
                this.currentCleanConfig = data.clean_config || '';
                this.currentFullConfig = data.full_config || '';
                this.currentConfigType = 'clean';
                
                // Update date information in the modal
                if (data.created_at) {
                    const createdDate = new Date(data.created_at * 1000);
                    const formattedCreatedDate = createdDate.toLocaleString('en-GB', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                    });
                    const createdAtSpan = document.getElementById('createdAt');
                    if (createdAtSpan) createdAtSpan.textContent = formattedCreatedDate;
                } else {
                    const createdAtSpan = document.getElementById('createdAt');
                    if (createdAtSpan) createdAtSpan.textContent = 'Unknown';
                }
                
                if (data.suspend_at) {
                    const suspendDate = new Date(data.suspend_at * 1000);
                    const formattedSuspendDate = suspendDate.toLocaleString('en-GB', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                    });
                    const suspendAtSpan = document.getElementById('suspendAt');
                    if (suspendAtSpan) suspendAtSpan.textContent = formattedSuspendDate;
                } else {
                    const suspendAtSpan = document.getElementById('suspendAt');
                    if (suspendAtSpan) suspendAtSpan.textContent = 'Not set';
                }
            } else {
                const configUrl = `/api/servers/${this.qrServerId}/clients/${this.qrClientId}/config`;
                const configResponse = await fetch(configUrl);
                if (!configResponse.ok) {
                    throw new Error('Failed to fetch config');
                }
                const configText = await configResponse.text();
                this.currentCleanConfig = configText;
                this.currentFullConfig = configText;
                this.currentConfigType = 'clean';
            }
            
            // Update UI elements
            const configTextArea = document.getElementById('configText');
            const configLengthSpan = document.getElementById('configLength');
            const configTypeLabel = document.getElementById('configType');
            
            if (configTextArea) configTextArea.value = this.currentCleanConfig;
            if (configLengthSpan) configLengthSpan.textContent = `Length: ${this.currentCleanConfig.length} chars`;
            if (configTypeLabel) configTypeLabel.textContent = 'Clean Config';
            
            // Get DOM elements
            const qrWarning = document.getElementById('qrTooLargeWarning');
            const qrContainer = document.getElementById('qrCodeContainer');
            const qrCodeText = document.getElementById('qrCodeText');
            const downloadQRBtn = document.getElementById('downloadQRBtn');
            const qrDiv = document.getElementById('qrcode');
            
            // Check if config is too large for QR code
            const isTooLarge = this.currentCleanConfig.length > 2000;
            
            if (isTooLarge) {
                // Show size warning BEFORE attempting QR generation
                this.showSizeWarning(qrWarning, qrContainer, qrCodeText, downloadQRBtn, qrDiv);
                return; // Stop here, don't try to generate QR code
            }
            else {
                // Config is small enough, try to generate QR code
                this.generateQRCode(qrWarning, qrContainer, qrCodeText, downloadQRBtn, qrDiv);
            }
        } catch (error) {
            console.error('Error fetching config for QR code:', error);
            this.showTempMessage('Failed to generate QR code: ' + error.message, 'error');
            this.closeQRModal();
        }
    }

    // Helper method to show size warning
    showSizeWarning(qrWarning, qrContainer, qrCodeText, downloadQRBtn, qrDiv) {
        // Hide QR code section
        if (qrContainer) qrContainer.classList.add('hidden');
        if (qrCodeText) qrCodeText.classList.add('hidden');
        if (downloadQRBtn) downloadQRBtn.classList.add('hidden');
        if (qrDiv) qrDiv.innerHTML = '';
        
        // Show warning with size information
        if (qrWarning) {
            qrWarning.classList.remove('hidden');
            const warningText = qrWarning.querySelector('p');
            if (warningText) {
                warningText.innerHTML =
                    `<strong>Config too large for QR code!</strong><br>
                    Configuration size: ${this.currentCleanConfig.length} characters (max: 2000).<br>
                    Please use "Download Config File" instead.`;
            }
        }
    }

    // Helper method to generate QR code
    generateQRCode(qrWarning, qrContainer, qrCodeText, downloadQRBtn, qrDiv) {
        // Show QR code section
        if (qrWarning) qrWarning.classList.add('hidden');
        if (qrContainer) qrContainer.classList.remove('hidden');
        if (qrCodeText) qrCodeText.classList.remove('hidden');
        if (downloadQRBtn) downloadQRBtn.classList.remove('hidden');
        
        // Clear previous QR code
        if (qrDiv) {
            qrDiv.innerHTML = '';
            
            try {
                // Generate new QR code
                new QRCode(qrDiv, {
                    text: this.currentCleanConfig,
                    width: 300,
                    height: 300,
                    colorDark: "#000000",
                    colorLight: "#ffffff",
                    correctLevel: QRCode.CorrectLevel.M,
                    margin: 1
                });
                
                console.log('QR code generated successfully');
                
            } catch (qrError) {
                console.error('QR code generation error:', qrError);
                
                // Show error in warning box
                if (qrWarning) {
                    qrWarning.classList.remove('hidden');
                    const warningText = qrWarning.querySelector('p');
                    if (warningText) {
                        warningText.innerHTML =
                            `<strong>Failed to generate QR code!</strong><br>
                            ${qrError.message}<br>
                            Please use "Download Config File" instead.`;
                    }
                    
                    // Hide QR code section again
                    if (qrContainer) qrContainer.classList.add('hidden');
                    if (qrCodeText) qrCodeText.classList.add('hidden');
                    if (downloadQRBtn) downloadQRBtn.classList.add('hidden');
                }
            }
        }
    }

    updateConfigTypeLabel() {
        const configTypeLabel = document.getElementById('configType');
        if (configTypeLabel) {
            configTypeLabel.textContent = this.currentConfigType === 'clean' ? 'Clean Config' : 'Full Config';
        }
    }

    toggleConfigView() {
        const configTextArea = document.getElementById('configText');
        
        if (this.currentConfigType === 'clean') {
            // Switch to full config
            configTextArea.value = this.currentFullConfig;
            this.currentConfigType = 'full';
        } else {
            // Switch to clean config
            configTextArea.value = this.currentCleanConfig;
            this.currentConfigType = 'clean';
        }
        
        this.updateConfigTypeLabel();
    }

    downloadQRCode(clientName, serverName) {
        const qrContainer = document.getElementById('qrcode');
        if (!qrContainer) return;
        
        const canvas = qrContainer.querySelector('canvas');
        if (!canvas) return;
        
        const cleanClientName = clientName ? clientName.replace(/[^a-z0-9]/gi, '_') : 'client';
        const cleanServerName = serverName ? serverName.replace(/[^a-z0-9]/gi, '_') : 'server';
        
        const link = document.createElement('a');
        link.download = `${cleanClientName}_qr_code_${cleanServerName}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
    }

    copyConfigText() {
        const configTextArea = document.getElementById('configText');
        if (configTextArea) {
            configTextArea.select();
            configTextArea.setSelectionRange(0, 99999); // For mobile devices
            
            try {
                navigator.clipboard.writeText(configTextArea.value).then(() => {
                    this.showTempMessage('Configuration copied to clipboard!', 'success');
                }).catch(err => {
                    // Fallback for older browsers
                    document.execCommand('copy');
                    this.showTempMessage('Configuration copied to clipboard!', 'success');
                });
            } catch (err) {
                document.execCommand('copy');
                this.showTempMessage('Configuration copied to clipboard!', 'success');
            }
        }
    }

    copyToClipboard(text) {
        // Decode base64 text if it's the JSON data
        try {
            const decodedText = atob(text);
            const jsonData = JSON.parse(decodedText);
            text = jsonData.config_content || decodedText;
        } catch (e) {
            // If it's not base64 JSON, use the text as is
        }

        navigator.clipboard.writeText(text).then(() => {
            // Show a temporary notification
            this.showTempMessage('Configuration copied to clipboard!', 'success');
        }).catch(err => {
            console.error('Failed to copy: ', err);
            this.showTempMessage('Failed to copy to clipboard', 'error');
        });
    }

    // ============ EXPORT/IMPORT METHODS ============

    exportAll() {
        const btn = this.getElement('exportAllBtn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg> Exporting...';
        }

        fetch('/api/export/all')
            .then(response => {
                if (!response.ok) throw new Error('Export failed');
                return response.blob();
            })
            .then(blob => {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `awg-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                this.showImportStatus('Full backup exported successfully!', 'success');
            })
            .catch(error => {
                console.error('Export error:', error);
                this.showImportStatus('Export failed: ' + error.message, 'error');
            })
            .finally(() => {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg> Export All (Full Backup)';
                }
            });
    }

    exportServer(serverId) {
        fetch(`/api/servers/${serverId}/export`)
            .then(response => {
                if (!response.ok) throw new Error('Export failed');
                return response.blob();
            })
            .then(blob => {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `awg-server-export-${serverId}-${Date.now()}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                this.showImportStatus('Server exported successfully!', 'success');
            })
            .catch(error => {
                console.error('Export error:', error);
                alert('Export failed: ' + error.message);
            });
    }

    exportClient(serverId, clientId) {
        fetch(`/api/servers/${serverId}/clients/${clientId}/export`)
            .then(response => {
                if (!response.ok) throw new Error('Export failed');
                return response.blob();
            })
            .then(blob => {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `awg-client-export-${clientId}-${Date.now()}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                this.showImportStatus('Client exported successfully!', 'success');
            })
            .catch(error => {
                console.error('Export error:', error);
                alert('Export failed: ' + error.message);
            });
    }

    setupImportListeners() {
        const importBtn = this.getElement('importBtn');
        const importFileInput = this.getElement('importFileInput');

        if (importBtn && importFileInput) {
            importBtn.addEventListener('click', () => {
                importFileInput.click();
            });

            importFileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) {
                    this.importConfig(file);
                    importFileInput.value = ''; // Reset for next import
                }
            });
        }
    }

    importConfig(file) {
        const formData = new FormData();
        formData.append('file', file);

        const importBtn = this.getElement('importBtn');
        if (importBtn) {
            importBtn.disabled = true;
            importBtn.innerHTML = '<svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg> Importing...';
        }

        fetch('/api/import', {
            method: 'POST',
            body: formData
        })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                this.showImportStatus(data.message, 'success');
                this.loadServers();
            } else {
                this.showImportStatus('Import failed: ' + (data.error || 'Unknown error'), 'error');
            }
        })
        .catch(error => {
            console.error('Import error:', error);
            this.showImportStatus('Import failed: ' + error.message, 'error');
        })
        .finally(() => {
            if (importBtn) {
                importBtn.disabled = false;
                importBtn.innerHTML = '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg> Import Configuration';
            }
        });
    }

    importClientToServer(serverId) {
        // Create a temporary file input for this specific server
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';

        input.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const formData = new FormData();
            formData.append('file', file);

            fetch(`/api/import/client/${serverId}`, {
                method: 'POST',
                body: formData
            })
            .then(response => response.json())
            .then(data => {
                if (data.success) {
                    this.showImportStatus(data.message, 'success');
                    this.loadServers();
                } else {
                    alert('Import failed: ' + (data.error || 'Unknown error'));
                }
            })
            .catch(error => {
                console.error('Import error:', error);
                alert('Import failed: ' + error.message);
            });
        });

        input.click();
    }

    showImportStatus(message, type) {
        const statusEl = this.getElement('importStatus');
        if (statusEl) {
            statusEl.textContent = message;
            statusEl.className = `text-sm ${type === 'success' ? 'text-green-600' : 'text-red-600'}`;
            statusEl.classList.remove('hidden');

            setTimeout(() => {
                statusEl.classList.add('hidden');
            }, 5000);
        }
    }

    showTempMessage(message, type) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `fixed top-4 right-4 px-4 py-2 rounded text-white text-sm z-50 ${
            type === 'success' ? 'bg-green-500' : 'bg-red-500'
        }`;
        messageDiv.textContent = message;

        document.body.appendChild(messageDiv);

        setTimeout(() => {
            messageDiv.remove();
        }, 3000);
    }

    // ============ LOGS METHODS ============

    createLogsSection() {
        const mainContainer = document.querySelector('.container.mx-auto.p-4');
        if (!mainContainer) return;
        
        const logsHtml = `
            <div class="mt-8 bg-white rounded-lg shadow-md">
                <div class="flex justify-between items-center p-4 cursor-pointer hover:bg-gray-50"
                    onclick="amneziaApp.toggleLogsSection()">
                    <h2 class="text-xl font-bold text-gray-800">📋 System Logs</h2>
                    <button class="text-gray-600 hover:text-gray-800">
                        <span id="logsToggleIcon">▼</span>
                    </button>
                </div>
                <div id="logsContainer" class="hidden p-4 border-t border-gray-200">
                    <div id="logTabs" class="mb-4">
                        <!-- Tabs will be loaded here -->
                    </div>
                    <div id="logContent" class="mt-4">
                        <!-- Log content will be displayed here -->
                    </div>
                </div>
            </div>
        `;
        
        mainContainer.insertAdjacentHTML('beforeend', logsHtml);
    }

    toggleLogsSection() {
        const container = this.getElement('logsContainer');
        const icon = this.getElement('logsToggleIcon');
        
        if (container && icon) {
            if (container.classList.contains('hidden')) {
                container.classList.remove('hidden');
                icon.textContent = '▲';
                // Load logs when expanded
                this.loadLogsList();
            } else {
                container.classList.add('hidden');
                icon.textContent = '▼';
            }
        }
    }

    loadLogsList() {
        fetch('/api/logs/list')
            .then(response => response.json())
            .then(logs => {
                this.renderLogTabs(logs);
            })
            .catch(error => {
                console.error('Error loading logs list:', error);
                const tabsContainer = this.getElement('logTabs');
                if (tabsContainer) {
                    tabsContainer.innerHTML = '<div class="text-red-500 p-4">Error loading logs</div>';
                }
            });
    }

    renderLogTabs(logs) {
        const tabsContainer = this.getElement('logTabs');
        const contentContainer = this.getElement('logContent');
        
        if (!tabsContainer || !contentContainer) return;
        
        if (logs.length === 0) {
            tabsContainer.innerHTML = '<div class="text-gray-500 p-4">No log files available</div>';
            contentContainer.innerHTML = '';
            return;
        }
        
        // Store logs data
        this.availableLogs = logs;
        
        // Create tab buttons
        tabsContainer.innerHTML = `
            <div class="flex flex-wrap border-b border-gray-200">
                ${logs.map((log, index) => `
                    <button class="log-tab px-4 py-2 text-sm font-medium focus:outline-none transition-colors duration-200 ${index === 0 ? 'border-b-2 border-blue-500 text-blue-600' : 'text-gray-500 hover:text-gray-700 hover:border-gray-300'}"
                            data-log-index="${index}"
                            onclick="amneziaApp.switchLogTab(${index})">
                        ${this.escapeHtml(log.name)}
                        <span class="ml-1 text-xs text-gray-400">(${log.size_human})</span>
                    </button>
                `).join('')}
                <div class="flex-1"></div>
                <div class="flex space-x-2">
                    <button onclick="amneziaApp.reloadCurrentLog()"
                            class="px-3 py-1 text-sm bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors duration-200 flex items-center">
                        🔄 Reload
                    </button>
                    <button onclick="amneziaApp.downloadCurrentLog()"
                            class="px-3 py-1 text-sm bg-green-500 text-white rounded hover:bg-green-600 transition-colors duration-200 flex items-center">
                        💾 Download
                    </button>
                </div>
            </div>
        `;
        
        // Load first log by default
        if (logs.length > 0) {
            this.currentLogIndex = 0;
            this.loadLogContent(logs[0].path);
        }
    }

    switchLogTab(index) {
        if (!this.availableLogs || index >= this.availableLogs.length) return;
        
        this.currentLogIndex = index;
        const log = this.availableLogs[index];
        
        // Update tab styling
        const tabs = document.querySelectorAll('.log-tab');
        tabs.forEach((tab, i) => {
            if (i === index) {
                tab.classList.add('border-b-2', 'border-blue-500', 'text-blue-600');
                tab.classList.remove('text-gray-500', 'hover:text-gray-700');
            } else {
                tab.classList.remove('border-b-2', 'border-blue-500', 'text-blue-600');
                tab.classList.add('text-gray-500', 'hover:text-gray-700');
            }
        });
        
        // Load content
        this.loadLogContent(log.path);
    }

    loadLogContent(logPath) {
        const contentContainer = this.getElement('logContent');
        if (!contentContainer) return;
        
        // Show loading indicator
        contentContainer.innerHTML = `
            <div class="flex justify-center items-center h-64">
                <div class="text-gray-500">Loading logs...</div>
            </div>
        `;
        
        fetch(`/api/logs/view?path=${encodeURIComponent(logPath)}&lines=100`)
            .then(response => response.json())
            .then(data => {
                if (data.error) {
                    contentContainer.innerHTML = `<div class="text-red-500 p-4">Error: ${data.error}</div>`;
                    return;
                }
                
                // Get current log type
                const logType = this.availableLogs[this.currentLogIndex].type;
                
                // Format log lines with syntax highlighting
                const formattedLines = this.formatLogLines(data.lines, logType);
                
                contentContainer.innerHTML = `
                    <div class="bg-gray-900 text-gray-100 p-4 rounded-lg overflow-x-auto">
                        <div class="text-xs text-gray-400 mb-2 pb-2 border-b border-gray-700">
                            📄 Showing last ${data.line_count} of ${data.total_lines} lines
                        </div>
                        <pre class="font-mono text-xs leading-relaxed log-lines" style="white-space: pre-wrap; word-wrap: break-word;">${formattedLines}</pre>
                    </div>
                `;
            })
            .catch(error => {
                console.error('Error loading log content:', error);
                contentContainer.innerHTML = `<div class="text-red-500 p-4">Error loading log content: ${error.message}</div>`;
            });
    }

    formatLogLines(logText, logType) {
        const lines = logText.split('\n');
        const formattedLines = [];
        
        for (let line of lines) {
            if (!line.trim()) {
                formattedLines.push('');
                continue;
            }
            
            let formattedLine = this.escapeHtml(line);
            
            // Color coding based on log type
            if (logType === 'error') {
                formattedLine = formattedLine
                    .replace(/error/gi, '<span class="text-red-400">$&</span>')
                    .replace(/fatal/gi, '<span class="text-red-600 font-bold">$&</span>')
                    .replace(/warning/gi, '<span class="text-yellow-400">$&</span>')
                    .replace(/critical/gi, '<span class="text-red-500 font-bold">$&</span>');
            } else if (logType === 'access') {
                // Highlight HTTP status codes
                formattedLine = formattedLine
                    .replace(/\b(200|201|204)\b/g, '<span class="text-green-400">$&</span>')
                    .replace(/\b(301|302|304)\b/g, '<span class="text-blue-400">$&</span>')
                    .replace(/\b(400|401|403|404|405)\b/g, '<span class="text-yellow-400">$&</span>')
                    .replace(/\b(500|502|503|504)\b/g, '<span class="text-red-400">$&</span>');
            } else {
                // General log highlighting
                formattedLine = formattedLine
                    .replace(/ERROR/gi, '<span class="text-red-400">$&</span>')
                    .replace(/WARNING/gi, '<span class="text-yellow-400">$&</span>')
                    .replace(/INFO/gi, '<span class="text-blue-400">$&</span>')
                    .replace(/DEBUG/gi, '<span class="text-gray-400">$&</span>');
            }
            
            // Highlight IP addresses
            formattedLine = formattedLine.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<span class="text-cyan-400">$&</span>');
            
            // Highlight timestamps (common formats)
            formattedLine = formattedLine.replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/g, '<span class="text-purple-400">$&</span>');
            formattedLine = formattedLine.replace(/\d{2}\/[a-zA-Z]{3}\/\d{4}:\d{2}:\d{2}:\d{2}/g, '<span class="text-purple-400">$&</span>');
            
            formattedLines.push(formattedLine);
        }
        
        return formattedLines.join('\n');
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    escapeAttr(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    reloadCurrentLog() {
        if (this.availableLogs && this.currentLogIndex !== undefined) {
            const log = this.availableLogs[this.currentLogIndex];
            this.loadLogContent(log.path);
        }
    }

    downloadCurrentLog() {
        if (this.availableLogs && this.currentLogIndex !== undefined) {
            const log = this.availableLogs[this.currentLogIndex];
            window.open(`/api/logs/download?path=${encodeURIComponent(log.path)}`, '_blank');
        }
    }
}

// Initialize the application
const amneziaApp = new AmneziaApp();