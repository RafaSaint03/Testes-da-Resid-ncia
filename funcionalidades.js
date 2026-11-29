// Estado global da demonstracao
(function inicializarNexusStore() {
    const STORE_KEY = 'nexusStoreState';
    const preferenciasLegadas = {
        thickBorders: 'nexusA11yThickBorders',
        highContrast: 'nexusA11yHighContrast',
        reducedMotion: 'nexusA11yReducedMotion'
    };

    function lerJSON(chave) {
        try {
            const valor = localStorage.getItem(chave);
            return valor ? JSON.parse(valor) : null;
        } catch (erro) {
            console.error(`Não foi possível ler ${chave} do armazenamento local.`, erro);
            return null;
        }
    }

    function lerPreferenciaLegada(chave) {
        try {
            return localStorage.getItem(chave) === 'true';
        } catch (erro) {
            console.error('Não foi possível ler uma preferência de acessibilidade.', erro);
            return false;
        }
    }

    const salvo = lerJSON(STORE_KEY);
    const estadoInicial = {
        manager: salvo && salvo.manager ? salvo.manager : null,
        institution: salvo && salvo.institution ? salvo.institution : null,
        session: salvo && salvo.session ? salvo.session : { authenticated: false },
        indicators: salvo && salvo.indicators ? salvo.indicators : { rates: null, currencies: null, updatedAt: null },
        simulations: salvo && Array.isArray(salvo.simulations) ? salvo.simulations : [],
        preferences: {
            thickBorders: salvo && salvo.preferences ? !!salvo.preferences.thickBorders : lerPreferenciaLegada(preferenciasLegadas.thickBorders),
            highContrast: salvo && salvo.preferences ? !!salvo.preferences.highContrast : lerPreferenciaLegada(preferenciasLegadas.highContrast),
            reducedMotion: salvo && salvo.preferences ? !!salvo.preferences.reducedMotion : lerPreferenciaLegada(preferenciasLegadas.reducedMotion),
            tutorialDismissed: salvo && salvo.preferences ? !!salvo.preferences.tutorialDismissed : false
        }
    };

    function reducer(state, action) {
        switch (action.type) {
            case 'REGISTER_ACCOUNT':
                return Object.assign({}, state, {
                    manager: action.manager,
                    institution: action.institution,
                    session: { authenticated: true, authenticatedAt: new Date().toISOString() }
                });
            case 'LOGIN':
                return Object.assign({}, state, {
                    session: { authenticated: true, authenticatedAt: new Date().toISOString() }
                });
            case 'LOGOUT':
                return Object.assign({}, state, {
                    session: { authenticated: false }
                });
            case 'UPDATE_ACCOUNT':
                return Object.assign({}, state, {
                    manager: Object.assign({}, state.manager, action.manager),
                    institution: Object.assign({}, state.institution, action.institution)
                });
            case 'SET_PREFERENCE':
                return Object.assign({}, state, {
                    preferences: Object.assign({}, state.preferences, { [action.name]: !!action.value })
                });
            case 'SET_MARKET_DATA':
                return Object.assign({}, state, {
                    indicators: Object.assign({}, state.indicators, action.indicators)
                });
            case 'SAVE_SIMULATION':
                return Object.assign({}, state, {
                    simulations: [action.simulation].concat(state.simulations || [])
                });
            case 'DELETE_SIMULATION':
                return Object.assign({}, state, {
                    simulations: state.simulations.filter((item) => item.id !== action.id)
                });
            case 'HYDRATE_STATE':
                return action.state;
            default:
                return state || estadoInicial;
        }
    }

    if (!window.Redux || typeof window.Redux.createStore !== 'function') {
        console.error('Redux Core não foi carregado. Verifique a conexão com a CDN para iniciar o armazenamento da demonstração.');
        return;
    }

    window.nexusStore = window.Redux.createStore(reducer, estadoInicial);
    window.nexusStore.subscribe(() => {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify(window.nexusStore.getState()));
        } catch (erro) {
            console.error('Não foi possível sincronizar os dados da demonstração com o armazenamento local.', erro);
            window.dispatchEvent(new CustomEvent('nexus:storage-error', { detail: erro }));
        }
    });

    window.nexusHashPassword = async function (senha, saltExistente) {
        if (!window.crypto || !window.crypto.subtle) {
            throw new Error('Este navegador não oferece armazenamento seguro de credenciais nesta origem. Abra o site pelo Live Server.');
        }
        const salt = saltExistente
            ? Uint8Array.from(atob(saltExistente), (caractere) => caractere.charCodeAt(0))
            : window.crypto.getRandomValues(new Uint8Array(16));
        const chave = await window.crypto.subtle.importKey(
            'raw',
            new TextEncoder().encode(senha),
            'PBKDF2',
            false,
            ['deriveBits']
        );
        const bits = await window.crypto.subtle.deriveBits(
            { name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' },
            chave,
            256
        );
        const hash = Array.from(new Uint8Array(bits), (byte) => String.fromCharCode(byte)).join('');
        const saltBase64 = Array.from(salt, (byte) => String.fromCharCode(byte)).join('');
        return {
            algorithm: 'PBKDF2-SHA-256',
            iterations: 210000,
            salt: btoa(saltBase64),
            hash: btoa(hash)
        };
    };

    window.nexusVerifyPassword = async function (senha, credencial) {
        const derivada = await window.nexusHashPassword(senha, credencial.salt);
        const esperado = atob(credencial.hash);
        const recebido = atob(derivada.hash);
        if (esperado.length !== recebido.length) return false;
        let diferenca = 0;
        for (let indice = 0; indice < esperado.length; indice++) {
            diferenca |= esperado.charCodeAt(indice) ^ recebido.charCodeAt(indice);
        }
        return diferenca === 0;
    };
})();

window.nexusLoadMarketData = async function () {
    const store = window.nexusStore;
    if (!store) throw new Error('O estado global não foi iniciado.');

    const estadoAtual = store.getState();
    const cacheAtual = estadoAtual.indicators || {};
    const mesesFallback = [0.42, 0.38, 0.26, 0.46, 0.38, 0.24, 0.26, 0.48, 0.56, 0.24, 0.18, 0.33];
    const fallbackValores = {
        selic: [10.5, 10.5, 10.5, 11.25, 11.25, 11.25, 12.25, 12.25, 12.25, 13.25, 14.25, 15],
        cdi: [0.87, 0.83, 0.91, 0.88, 0.93, 0.95, 1.05, 1.01, 1.04, 1.12, 1.14, 1.16],
        ipca: mesesFallback
    };

    function gerarFallback(nome) {
        const agora = new Date();
        return fallbackValores[nome].map((valor, indice) => {
            const data = new Date(agora.getFullYear(), agora.getMonth() - (11 - indice), 1);
            return {
                data: `${String(data.getDate()).padStart(2, '0')}/${String(data.getMonth() + 1).padStart(2, '0')}/${data.getFullYear()}`,
                valor: String(valor)
            };
        });
    }

    function lerSerie(registros) {
        if (!Array.isArray(registros)) throw new Error('A resposta do Banco Central não trouxe uma série válida.');
        const resultado = registros.map((item) => ({
            data: String(item.data || ''),
            valor: Number(String(item.valor || '').replace(',', '.'))
        })).filter((item) => item.data && Number.isFinite(item.valor));
        if (!resultado.length) throw new Error('A série do Banco Central veio sem valores utilizáveis.');
        const dataEmOrdem = (data) => {
            const [dia, mes, ano] = data.split('/').map(Number);
            return new Date(ano, mes - 1, dia).getTime();
        };
        return resultado.sort((a, b) => dataEmOrdem(a.data) - dataEmOrdem(b.data));
    }

    function anualizarMensal(registros) {
        return (registros.slice(-12).reduce((total, item) => total * (1 + item.valor / 100), 1) - 1) * 100;
    }

    async function carregarSerie(nome, codigo) {
        const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${codigo}/dados/ultimos/12?formato=json`;
        try {
            const resposta = await fetch(url, { cache: 'no-store' });
            if (!resposta.ok) throw new Error(`Banco Central respondeu ${resposta.status} para a série ${codigo}.`);
            return { records: lerSerie(await resposta.json()), source: 'api' };
        } catch (erro) {
            console.warn(`Série ${nome} indisponível; usando o último cache ou a referência demonstrativa.`, erro);
            const cache = cacheAtual.rates && cacheAtual.rates[nome];
            if (cache && Array.isArray(cache.records) && cache.records.length) {
                try {
                    return { records: lerSerie(cache.records), source: 'cache' };
                } catch (erroCache) {
                    console.warn(`O cache da série ${nome} não é válido; usando a referência demonstrativa.`, erroCache);
                }
            }
            return { records: lerSerie(gerarFallback(nome)), source: 'demo' };
        }
    }

    async function carregarMoedas() {
        try {
            const resposta = await fetch('https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL,BTC-BRL', { cache: 'no-store' });
            if (!resposta.ok) throw new Error(`AwesomeAPI respondeu ${resposta.status}.`);
            const dados = await resposta.json();
            function lerCotacao(codigo) {
                const cotacao = dados[`${codigo}BRL`];
                const value = Number(cotacao && cotacao.bid);
                const change = Number(cotacao && cotacao.pctChange);
                if (!Number.isFinite(value) || !Number.isFinite(change)) {
                    throw new Error(`A cotacao ${codigo} veio sem valores utilizaveis.`);
                }
                return { value, change, updatedAt: cotacao.create_date || '' };
            }
            return {
                values: {
                    USD: lerCotacao('USD'),
                    EUR: lerCotacao('EUR'),
                    BTC: lerCotacao('BTC')
                },
                source: 'api'
            };
        } catch (erro) {
            console.warn('Cotações externas indisponíveis; usando o último cache ou a referência demonstrativa.', erro);
            const cache = cacheAtual.currencies && cacheAtual.currencies.values;
            if (cache && ['USD', 'EUR', 'BTC'].every((codigo) => Number.isFinite(Number(cache[codigo] && cache[codigo].value)))) {
                return { values: cache, source: 'cache' };
            }
            return {
                values: {
                    USD: { value: 5.55, change: 0, updatedAt: 'Referencia demonstrativa' },
                    EUR: { value: 6.08, change: 0, updatedAt: 'Referencia demonstrativa' },
                    BTC: { value: 333588, change: 0, updatedAt: 'Referencia demonstrativa' }
                },
                source: 'demo'
            };
        }
    }

    const [selic, cdi, ipca, moedas] = await Promise.all([
        carregarSerie('selic', 432),
        carregarSerie('cdi', 4391),
        carregarSerie('ipca', 433),
        carregarMoedas()
    ]);
    const rates = {
        selic: {
            records: selic.records,
            latest: selic.records[selic.records.length - 1].valor,
            annual: selic.records[selic.records.length - 1].valor,
            asOf: selic.records[selic.records.length - 1].data,
            source: selic.source
        },
        cdi: {
            records: cdi.records,
            latest: cdi.records[cdi.records.length - 1].valor,
            annual: anualizarMensal(cdi.records),
            asOf: cdi.records[cdi.records.length - 1].data,
            source: cdi.source
        },
        ipca: {
            records: ipca.records,
            latest: ipca.records[ipca.records.length - 1].valor,
            annual: anualizarMensal(ipca.records),
            asOf: ipca.records[ipca.records.length - 1].data,
            source: ipca.source
        }
    };
    const indicators = {
        rates,
        currencies: { values: moedas.values, source: moedas.source },
        updatedAt: new Date().toISOString()
    };
    store.dispatch({ type: 'SET_MARKET_DATA', indicators });
    return indicators;
};

(function protegerPaginasInternas() {
    if (!window.nexusStore) return;
    const pagina = window.location.pathname.split('/').pop().toLowerCase();
    const paginasInternas = new Set([
        'inicio-gerente.html',
        'geral.html',
        'clientes.html',
        'carteiras.html',
        'movimentacoes.html',
        'investimentos.html',
        'relatorios.html',
        'config-gerente.html'
    ]);
    const estado = window.nexusStore.getState();
    const temCadastro = !!(
        estado.manager &&
        estado.manager.name &&
        estado.manager.email &&
        estado.manager.credentials &&
        estado.manager.credentials.hash &&
        estado.institution &&
        estado.institution.name
    );
    const autenticado = !!(estado.session && estado.session.authenticated);

    if (!temCadastro && (pagina === 'login.html' || paginasInternas.has(pagina))) {
        window.location.replace('cadastro.html?cadastro=necessario');
        return;
    }
    if (temCadastro && autenticado && (pagina === 'login.html' || pagina === 'cadastro.html')) {
        window.location.replace('inicio-gerente.html');
        return;
    }
    if (temCadastro && pagina === 'cadastro.html' && !autenticado) {
        window.location.replace('login.html?cadastro=existente');
        return;
    }
    if (paginasInternas.has(pagina) && !autenticado) {
        window.location.replace('login.html');
    }
})();

(function tornarLogoDaSidebarAtalhoInicial() {
    const store = window.nexusStore;
    if (!store || !store.getState) return;
    const estado = store.getState();
    if (!estado.session || !estado.session.authenticated) return;

    document.querySelectorAll('.sidebar-logo .logo-badge').forEach((logo) => {
        const link = document.createElement('a');
        link.className = 'sidebar-logo-home';
        link.href = 'inicio-gerente.html';
        link.setAttribute('aria-label', 'Ir para a tela inicial');
        link.title = 'Ir para a tela inicial';
        logo.parentNode.insertBefore(link, logo);
        link.appendChild(logo);
    });
})();

// PREFERÊNCIAS GLOBAIS DE ACESSIBILIDADE
(function inicializarPreferenciasAcessibilidade() {
    const preferencias = [
        {
            id: 'toggle-borders',
            chave: 'nexusA11yThickBorders',
            estado: 'thickBorders',
            classe: 'a11y-thick-borders'
        },
        {
            id: 'toggle-contrast',
            chave: 'nexusA11yHighContrast',
            estado: 'highContrast',
            classe: 'a11y-high-contrast'
        },
        {
            id: 'toggle-animations',
            chave: 'nexusA11yReducedMotion',
            estado: 'reducedMotion',
            classe: 'a11y-reduced-motion'
        }
    ];

    function lerPreferencia(chave) {
        try {
            return localStorage.getItem(chave) === 'true';
        } catch (erro) {
            console.error('Não foi possível carregar as preferências de acessibilidade.', erro);
            return false;
        }
    }

    function salvarPreferencia(chave, ativada) {
        try {
            localStorage.setItem(chave, String(ativada));
        } catch (erro) {
            console.error('Não foi possível salvar as preferências de acessibilidade.', erro);
        }
    }

    preferencias.forEach(preferencia => {
        const controle = document.getElementById(preferencia.id);
        const estadoSalvo = window.nexusStore && window.nexusStore.getState().preferences;
        const ativada = estadoSalvo
            ? !!estadoSalvo[preferencia.estado]
            : lerPreferencia(preferencia.chave);

        document.body.classList.toggle(preferencia.classe, ativada);
        if (!controle) return;

        controle.checked = ativada;
        controle.addEventListener('change', () => {
            const novoEstado = controle.checked;
            document.body.classList.toggle(preferencia.classe, novoEstado);
            salvarPreferencia(preferencia.chave, novoEstado);
            if (window.nexusStore) {
                window.nexusStore.dispatch({
                    type: 'SET_PREFERENCE',
                    name: preferencia.estado,
                    value: novoEstado
                });
            }
        });
    });
})();

/// MENU LATERAL RECOLHÍVEL ///
function toggleSidebar() {
    const app = document.getElementById('appContainer');
    const btn = document.getElementById('sidebarToggle');
    if (!app || !btn) return;

    if (window.matchMedia('(max-width: 900px)').matches || app.classList.contains('mobile-menu-open')) {
        const aberto = app.classList.toggle('mobile-menu-open');
        const gatilho = document.querySelector('.mobile-menu-toggle');
        const overlay = app.querySelector('.sidebar-overlay');
        document.body.classList.toggle('mobile-menu-open', aberto);
        [btn, gatilho].filter(Boolean).forEach((controle) => {
            controle.setAttribute('aria-expanded', String(aberto));
            controle.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
        });
        if (overlay) {
            overlay.setAttribute('aria-hidden', String(!aberto));
            overlay.tabIndex = aberto ? 0 : -1;
        }
        if (aberto) {
            const primeiroLink = app.querySelector('.sidebar-nav a');
            if (primeiroLink) primeiroLink.focus();
        } else if (gatilho && window.matchMedia('(max-width: 900px)').matches) {
            gatilho.focus();
        }
        return;
    }

    const recolhido = app.classList.toggle('collapsed');
    btn.setAttribute('aria-expanded', String(!recolhido));
    btn.setAttribute('aria-label', recolhido ? 'Expandir menu' : 'Recolher menu');

    try {
        localStorage.setItem('nexusSidebar', recolhido ? '1' : '0');
    } catch (e) { }
}

function inicializarMenuMobile() {
    const app = document.getElementById('appContainer');
    const sidebar = app && app.querySelector('.sidebar');
    const topbar = document.querySelector('.dashboard-topbar, .config-page .topbar');
    if (!app || !sidebar || !topbar) return;

    let gatilho = topbar.querySelector('.mobile-menu-toggle');
    if (!gatilho) {
        gatilho = document.createElement('button');
        gatilho.type = 'button';
        gatilho.className = 'icon-btn mobile-menu-toggle';
        gatilho.textContent = '☰';
        gatilho.setAttribute('aria-label', 'Abrir menu');
        gatilho.setAttribute('aria-expanded', 'false');
        gatilho.setAttribute('aria-controls', 'appContainer');
        topbar.insertBefore(gatilho, topbar.firstChild);
    }
    gatilho.addEventListener('click', toggleSidebar);
    const botaoSidebar = document.getElementById('sidebarToggle');
    if (botaoSidebar) {
        botaoSidebar.setAttribute('aria-expanded', 'false');
        botaoSidebar.setAttribute('aria-label', 'Abrir menu');
    }

    let overlay = app.querySelector('.sidebar-overlay');
    if (!overlay) {
        overlay = document.createElement('button');
        overlay.type = 'button';
        overlay.className = 'sidebar-overlay';
        overlay.setAttribute('aria-label', 'Fechar menu');
        overlay.setAttribute('aria-hidden', 'true');
        overlay.tabIndex = -1;
        sidebar.after(overlay);
    }
    overlay.addEventListener('click', () => {
        if (app.classList.contains('mobile-menu-open')) toggleSidebar();
    });

    sidebar.querySelectorAll('.sidebar-nav a').forEach((link) => {
        link.addEventListener('click', () => {
            if (app.classList.contains('mobile-menu-open')) toggleSidebar();
        });
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && app.classList.contains('mobile-menu-open')) {
            toggleSidebar();
        }
    });

    window.addEventListener('resize', () => {
        if (window.innerWidth > 900 && app.classList.contains('mobile-menu-open')) {
            toggleSidebar();
        }
    }, { passive: true });
}

function inicializarAnimacoesDeEntrada() {
    const seletores = [
        '[data-intro]',
        '.metric-card-dark',
        '.metric-card-light',
        '.chart-box-main',
        '.allocation-box',
        '.dist-box',
        '.positions-table-box',
        '.inv-calc-card',
        '.chart-line path',
        '.num',
        '[data-counter-value]'
    ].join(', ');
    const elementos = Array.from(document.querySelectorAll(seletores));
    if (!elementos.length) return;

    const contadoresIniciados = new WeakSet();
    function iniciarContador(elemento) {
        if (contadoresIniciados.has(elemento)) return;
        contadoresIniciados.add(elemento);

        const alvo = Number(elemento.dataset.counterValue || elemento.dataset.max);
        if (!Number.isFinite(alvo)) return;

        const moeda = elemento.dataset.counterFormat === 'currency';
        const decimal = !moeda && !Number.isInteger(alvo);
        const formatar = (valor) => moeda
            ? valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
            : (decimal ? valor.toFixed(1) : Math.round(valor)).toString().replace('.', ',');

        if (
            document.body.classList.contains('a11y-reduced-motion') ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            elemento.textContent = formatar(alvo);
            return;
        }

        const duracao = moeda ? 3200 : 2000;
        const inicio = performance.now();
        function atualizar(agora) {
            const progresso = Math.min((agora - inicio) / duracao, 1);
            const suavizado = 1 - Math.pow(1 - progresso, 3);
            elemento.textContent = formatar(alvo * suavizado);
            if (progresso < 1) requestAnimationFrame(atualizar);
        }
        requestAnimationFrame(atualizar);
    }

    function revelar(elemento) {
        const temporizador = Number(elemento.dataset.animationFallback);
        if (temporizador) window.clearTimeout(temporizador);
        delete elemento.dataset.animationFallback;
        elemento.classList.add('visivel');
        if (elemento.matches('.num, [data-counter-value]')) iniciarContador(elemento);
    }

    if (!('IntersectionObserver' in window)) {
        elementos.forEach((elemento) => {
            elemento.classList.add('animacao-entrada');
            revelar(elemento);
        });
        return;
    }

    const observador = new IntersectionObserver((entradas) => {
        entradas.forEach((entrada) => {
            if (!entrada.isIntersecting) return;
            revelar(entrada.target);
            observador.unobserve(entrada.target);
        });
    }, { threshold: 0.05 });

    elementos.forEach((elemento) => {
        elemento.classList.add('animacao-entrada');
        if (elemento.matches('.chart-line path')) {
            elemento.classList.remove('animacao-entrada');
        }

        const temporizador = window.setTimeout(() => {
            revelar(elemento);
            observador.unobserve(elemento);
        }, 600);
        elemento.dataset.animationFallback = String(temporizador);
        observador.observe(elemento);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const store = window.nexusStore;

    inicializarMenuMobile();
    inicializarAnimacoesDeEntrada();
    const updateTime = document.querySelector('.update-time');
    if (updateTime) {
        updateTime.textContent = `Atualizado hoje, às ${new Date().toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit'
        })}`;
    }

    function obterIniciais(nome) {
        return String(nome || '')
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((parte) => parte.charAt(0).toLocaleUpperCase('pt-BR'))
            .join('') || 'NX';
    }

    function atualizarIdentidade() {
        if (!store) return;
        const estado = store.getState();
        const gerente = estado.manager;
        const instituicao = estado.institution;
        if (!gerente || !instituicao) return;

        const iniciaisGerente = obterIniciais(gerente.name);
        const iniciaisInstituicao = obterIniciais(instituicao.name);
        document.querySelectorAll('.user-name').forEach((el) => { el.textContent = gerente.name; });
        document.querySelectorAll('.user-role').forEach((el) => { el.textContent = gerente.role || 'Gerente'; });
        document.querySelectorAll('.user-profile-topbar .user-avatar-circle, .novo-assessor-top .user-avatar-circle, .profile-avatar, .mini-logo').forEach((el) => {
            el.textContent = iniciaisGerente;
            el.setAttribute('aria-label', `Iniciais de ${gerente.name}`);
        });
        document.querySelectorAll('.acc-name, .institution-name').forEach((el) => { el.textContent = instituicao.name; });
        document.querySelectorAll('.acc-badge, .institution-avatar').forEach((el) => {
            el.textContent = iniciaisInstituicao;
            el.setAttribute('aria-label', `Iniciais de ${instituicao.name}`);
        });
        const accountTreeInstitution = $('accountTreeInstitution');
        if (accountTreeInstitution) accountTreeInstitution.textContent = instituicao.name;
        const accountTreeInitials = $('accountTreeInitials');
        if (accountTreeInitials) accountTreeInitials.textContent = iniciaisInstituicao;

        const greeting = document.querySelector('.greeting');
        if (greeting) greeting.textContent = `Olá, ${gerente.name.split(/\s+/)[0]}`;
        const welcomeTitle = $('welcome-title');
        if (welcomeTitle) welcomeTitle.textContent = `Olá, ${gerente.name.split(/\s+/)[0]}.`;
        const welcomeInstitution = $('welcome-institution');
        if (welcomeInstitution) welcomeInstitution.textContent = instituicao.name;
        document.querySelectorAll('[data-institution-welcome]').forEach((el) => {
            el.textContent = instituicao.name;
        });

        const campos = {
            'config-gerente-nome': gerente.name,
            'config-gerente-email': gerente.email,
            'config-gerente-cargo': gerente.role || 'Gerente',
            'config-instituicao-nome': instituicao.name
        };
        Object.keys(campos).forEach((id) => {
            const campo = $(id);
            if (campo && document.activeElement !== campo) campo.value = campos[id];
        });
        document.querySelectorAll('[data-institution-description]').forEach((el) => {
            el.textContent = `Dados da instituição ${instituicao.name} cadastrada nesta demonstração Nexus.`;
        });
        document.querySelectorAll('[data-institution-privacy]').forEach((el) => {
            el.textContent = `As informações são restritas à equipe autorizada da ${instituicao.name}.`;
        });
    }

    function mostrarAvisoGlobal(mensagem, tipo) {
        let aviso = $('authGlobalNotice');
        if (!aviso) {
            aviso = document.createElement('p');
            aviso.id = 'authGlobalNotice';
            aviso.className = 'auth-global-notice';
            aviso.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
            const destino = document.querySelector('.login-form-wrapper') || document.body;
            destino.insertBefore(aviso, destino.firstChild);
        }
        aviso.classList.toggle('is-error', tipo === 'error');
        aviso.textContent = mensagem;
    }

    atualizarIdentidade();
    const welcomeMarketSummary = $('welcome-market-summary');
    const welcomeMarketCaption = $('welcome-market-caption');
    if (welcomeMarketSummary && store) {
        function exibirResumoMercado(indicadores) {
            if (!indicadores || !indicadores.rates) return;
            const selic = indicadores.rates.selic.annual;
            const cdi = indicadores.rates.cdi.annual;
            welcomeMarketSummary.textContent = `Selic ${selic.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}% · CDI ${cdi.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
            if (welcomeMarketCaption) {
                const fontes = [indicadores.rates.selic.source, indicadores.rates.cdi.source];
                welcomeMarketCaption.textContent = fontes.includes('demo')
                    ? 'Referência demonstrativa: as fontes públicas estão indisponíveis.'
                    : fontes.includes('cache')
                        ? 'Últimos dados salvos; algumas fontes estão indisponíveis.'
                        : 'Taxa básica de juros e referência comum para renda fixa.';
            }
        }

        exibirResumoMercado(store.getState().indicators);
        window.nexusLoadMarketData().then(exibirResumoMercado).catch((erro) => {
            console.error('Não foi possível carregar o resumo de mercado do menu.', erro);
            welcomeMarketSummary.textContent = 'Indicadores indisponíveis';
            if (welcomeMarketCaption) welcomeMarketCaption.textContent = 'Tente novamente mais tarde na área de investimentos.';
        });
    }
    window.addEventListener('nexus:storage-error', () => {
        mostrarAvisoGlobal('O navegador bloqueou o salvamento local. Verifique as permissões de armazenamento antes de continuar.', 'error');
    });
    document.querySelectorAll('[data-logout], #btnLogout').forEach((botao) => {
        const sair = (evento) => {
            evento.preventDefault();
            if (store) store.dispatch({ type: 'LOGOUT' });
            window.location.href = 'login.html';
        };
        botao.addEventListener('click', sair);
        botao.addEventListener('keydown', (evento) => {
            if (evento.key === 'Enter' || evento.key === ' ') sair(evento);
        });
    });

    const btnSalvarConfiguracoes = $('btnSalvarConfiguracoes');
    if (btnSalvarConfiguracoes) {
        btnSalvarConfiguracoes.addEventListener('click', async () => {
            const nome = $('config-gerente-nome');
            const email = $('config-gerente-email');
            const cargo = $('config-gerente-cargo');
            const instituicao = $('config-instituicao-nome');
            const senha = $('config-gerente-senha');
            if (!store || !nome || !email || !instituicao) return;
            if (nome.value.trim().length < 2 || !emailValido(email.value.trim()) || instituicao.value.trim().length < 2) {
                mostrarAvisoGlobal('Confira o nome, o e-mail e o nome da instituição antes de salvar.', 'error');
                return;
            }

            btnSalvarConfiguracoes.disabled = true;
            try {
                const gerenteAtual = store.getState().manager;
                const manager = {
                    name: nome.value.trim(),
                    email: email.value.trim().toLocaleLowerCase('pt-BR'),
                    role: cargo ? cargo.value.trim() : 'Gerente'
                };
                if (senha && senha.value) {
                    if (senha.value.length < 8) throw new Error('A nova senha precisa ter pelo menos 8 caracteres.');
                    manager.credentials = await window.nexusHashPassword(senha.value);
                    senha.value = '';
                } else if (gerenteAtual && gerenteAtual.credentials) {
                    manager.credentials = gerenteAtual.credentials;
                }
                store.dispatch({
                    type: 'UPDATE_ACCOUNT',
                    manager,
                    institution: { name: instituicao.value.trim() }
                });
                atualizarIdentidade();
                mostrarAvisoGlobal('Dados do gerente e da instituição salvos neste navegador.', 'info');
            } catch (erroConfiguracoes) {
                console.error('Não foi possível salvar as configurações da conta.', erroConfiguracoes);
                mostrarAvisoGlobal(erroConfiguracoes.message || 'Não foi possível salvar as alterações.', 'error');
            } finally {
                btnSalvarConfiguracoes.disabled = false;
            }
        });
    }

    const parametrosAuth = new URLSearchParams(window.location.search);
    if (parametrosAuth.get('cadastro') === 'necessario') {
        mostrarAvisoGlobal('Para acessar o painel, crie primeiro o cadastro da instituição e do gerente neste navegador.', 'info');
    } else if (parametrosAuth.get('cadastro') === 'existente') {
        mostrarAvisoGlobal('Já existe um cadastro neste navegador. Entre com o e-mail e a senha cadastrados.', 'info');
    }

    // =========================================================
    // 0. UTILITÁRIOS DE EXPORTAÇÃO (usados por todas as páginas)
    // =========================================================
    function csvCelula(valor) {
        const texto = String(valor == null ? '' : valor);
        return /[;"\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
    }

    function dataISO(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    function dataHoraBR(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    function textoLimpo(el) {
        return (el.innerText || el.textContent || '')
            .replace(/\s*\n\s*/g, ' · ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function slug(texto) {
        return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'relatorio';
    }

    // Gera o arquivo .csv (separador ";", com BOM para abrir certo no Excel) e baixa
    function baixarCSV(nomeBase, linhas) {
        const csv = linhas.map((l) => l.map(csvCelula).join(';')).join('\r\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `${nomeBase}-${dataISO(new Date())}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    // Converte uma <table> do DOM em linhas (título da caixa, cabeçalho e corpo visível)
    function blocoDaTabela(tabela) {
        const cabecalho = Array.from(tabela.querySelectorAll('thead th')).map(textoLimpo);
        const corpo = Array.from(tabela.querySelectorAll('tbody tr'))
            .filter((tr) => !tr.hidden && !tr.closest('[hidden]'))
            .map((tr) => Array.from(tr.children).map(textoLimpo));
        if (corpo.length === 0) return [];

        const caixa = tabela.closest('.positions-table-box, .chart-box-main, section');
        const nome = caixa && caixa.querySelector('h2, h3');
        const bloco = [];
        if (nome) bloco.push([textoLimpo(nome)]);
        if (cabecalho.length) bloco.push(cabecalho);
        return bloco.concat(corpo);
    }

    function montarRelatorio(titulo, secoes) {
        const linhas = [[titulo], ['Gerado em', dataHoraBR(new Date())]];
        secoes.forEach((secao) => {
            if (secao.length === 0) return;
            linhas.push([]);
            secao.forEach((l) => linhas.push(l));
        });
        return linhas;
    }

    // Relatório automático da página: indicadores, alocação e todas as tabelas visíveis
    function relatorioDaPagina() {
        const raiz = document.querySelector('.app-screen.active')
            || document.querySelector('.content-wrapper')
            || document.body;
        const h1 = raiz.querySelector('h1') || document.querySelector('h1');
        const titulo = h1 ? textoLimpo(h1) : document.title;

        const indicadores = [];
        raiz.querySelectorAll('.metric-card-dark, .metric-card-light').forEach((card) => {
            const rotulo = card.querySelector('.card-label-light, .card-label-dark');
            const valor = card.querySelector('.metric-value-white, .metric-value-dark');
            if (rotulo && valor) indicadores.push([textoLimpo(rotulo), textoLimpo(valor)]);
        });

        const alocacao = [];
        raiz.querySelectorAll('.legend-item').forEach((item) => {
            const valor = item.querySelector('.val');
            const nome = Array.from(item.childNodes)
                .filter((n) => !(n.nodeType === 1 && (n.classList.contains('val') || n.classList.contains('dot'))))
                .map((n) => n.textContent).join('').trim();
            if (nome) alocacao.push([nome, valor ? textoLimpo(valor) : '']);
        });

        const tabelas = Array.from(raiz.querySelectorAll('table'))
            .filter((tabela) => !tabela.closest('[hidden]'))
            .map(blocoDaTabela);

        return {
            titulo,
            linhas: montarRelatorio(titulo, [
                indicadores.length ? [['Indicadores']].concat(indicadores) : [],
                alocacao.length ? [['Alocação']].concat(alocacao) : []
            ].concat(tabelas))
        };
    }

    // =========================================================
    // 1. NAVEGAÇÃO SUAVE, MENU LATERAL E LOGIN
    // =========================================================
    const internalLinks = document.querySelectorAll('a[href^="#"]');

    internalLinks.forEach((link) => {
        link.addEventListener('click', function (e) {
            const targetId = this.getAttribute('href');
            if (targetId === '#') return;

            const targetElement = document.querySelector(targetId);
            if (targetElement) {
                e.preventDefault();
                targetElement.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        });
    });

    // Destaque no menu conforme rolagem da página
    const sections = document.querySelectorAll('section');
    const navLinks = document.querySelectorAll('.nav-links a');

    window.addEventListener('scroll', () => {
        let current = '';

        sections.forEach((section) => {
            const sectionTop = section.offsetTop;
            if (pageYOffset >= sectionTop - 200) {
                current = section.getAttribute('id');
            }
        });

        navLinks.forEach((link) => {
            link.classList.remove('active');
            if (link.getAttribute('href') === `#${current}`) {
                link.classList.add('active');
            }
        });
    });

    // Alternar visibilidade da senha na tela de login
    const togglePasswordBtn = $('togglePassword');
    const passwordInput = $('senha');

    if (togglePasswordBtn && passwordInput && !togglePasswordBtn.dataset.target) {
        togglePasswordBtn.addEventListener('click', () => {
            const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
            passwordInput.setAttribute('type', type);
            togglePasswordBtn.textContent = type === 'password' ? '👁️' : '👁️‍🗨️';
        });
    }

    // Login local para a demonstracao.
    const formLogin = $('formLogin');
    if (formLogin) {
        formLogin.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = $('email').value.trim().toLocaleLowerCase('pt-BR');
            const senha = $('senha').value;
            const erro = $('loginErro');
            const botao = $('btnEntrar');
            const gerente = store && store.getState().manager;

            if (erro) {
                erro.hidden = true;
                erro.textContent = '';
            }
            if (botao) botao.disabled = true;

            try {
                const valido = gerente &&
                    gerente.credentials &&
                    gerente.email.toLocaleLowerCase('pt-BR') === email &&
                    await window.nexusVerifyPassword(senha, gerente.credentials);
                if (!valido) {
                    if (erro) {
                        erro.textContent = 'E-mail ou senha incorretos. Confira os dados cadastrados e tente novamente.';
                        erro.hidden = false;
                    }
                    return;
                }

                store.dispatch({ type: 'LOGIN' });
                window.location.href = 'inicio-gerente.html';
            } catch (erroLogin) {
                console.error('Não foi possível validar o acesso local.', erroLogin);
                if (erro) {
                    erro.textContent = erroLogin.message || 'Não foi possível validar o acesso neste navegador.';
                    erro.hidden = false;
                }
            } finally {
                if (botao) botao.disabled = false;
            }
        });
    }

    // Restaura o estado do menu lateral ao abrir a página
    const app = $('appContainer');
    const btn = $('sidebarToggle');
    if (app && btn) {
        let salvo = null;
        try {
            salvo = localStorage.getItem('nexusSidebar');
        } catch (e) { }

        if (salvo === '1') {
            app.classList.add('collapsed');
            btn.setAttribute('aria-expanded', 'false');
            btn.setAttribute('aria-label', 'Expandir menu');
        }
    }

    // =========================================================
    // 2. CARTEIRAS: LISTA, BUSCA, FILTROS, PERÍODO E CSV
    // =========================================================
    const tbody = $('tabelaClientes');
    if (tbody) {
        const clientes = [
            { nome: 'Ana Luiza Martins', patrimonio: 1240000, perfil: 'Arrojado', status: 'ativo', abertaEm: '2024-03-10' },
            { nome: 'Bernardo Oliveira', patrimonio: 892400, perfil: 'Moderado', status: 'ativo', abertaEm: '2024-08-22' },
            { nome: 'Camila Freire', patrimonio: 575000, perfil: 'Moderado', status: 'analise', abertaEm: '2025-05-14' },
            { nome: 'Diego Nascimento', patrimonio: 460800, perfil: 'Conservador', status: 'ativo', abertaEm: '2025-11-03' },
            { nome: 'Elisa Montenegro', patrimonio: 318250, perfil: 'Arrojado', status: 'inativo', abertaEm: '2026-02-18' },
            { nome: 'Felipe Santoro', patrimonio: 275900, perfil: 'Conservador', status: 'ativo', abertaEm: '2026-09-09' }
        ];

        const rotulos = { ativo: 'Ativo', analise: 'Em análise', inativo: 'Inativo' };
        const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
        const iconeCarteira = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>`;

        const busca = $('buscaCliente');
        const perfil = $('filtroPerfil');
        const tabs = document.querySelectorAll('#statusTabs .tab');
        const vazio = $('vazio');

        const btnPeriodo = $('btnPeriodo');
        const popPeriodo = $('periodoPop');
        const labelPeriodo = $('periodoLabel');
        const inputInicio = $('dataInicio');
        const inputFim = $('dataFim');
        const erroPeriodo = $('periodoErro');

        const hojeCarteira = new Date();
        hojeCarteira.setHours(0, 0, 0, 0);

        let statusAtual = 'todas';
        let inicio = new Date(hojeCarteira);
        let fim = new Date(hojeCarteira);

        const pad = (n) => String(n).padStart(2, '0');
        const moeda = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
        const normaliza = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

        const paraData = (iso) => {
            const [a, m, d] = iso.split('-').map(Number);
            return new Date(a, m - 1, d);
        };
        const paraISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

        function rotuloPeriodo(i, f) {
            if (
                i.getFullYear() === f.getFullYear() &&
                i.getMonth() === f.getMonth() &&
                i.getDate() === f.getDate()
            ) {
                return `${pad(i.getDate())} ${meses[i.getMonth()]} ${i.getFullYear()}`;
            }
            if (i.getFullYear() === f.getFullYear() && i.getMonth() === f.getMonth()) {
                return `${pad(i.getDate())}–${pad(f.getDate())} ${meses[f.getMonth()]} ${f.getFullYear()}`;
            }
            return `${pad(i.getDate())} ${meses[i.getMonth()]} ${i.getFullYear()} – ${pad(f.getDate())} ${meses[f.getMonth()]} ${f.getFullYear()}`;
        }

        function filtrar() {
            const termo = normaliza(busca.value.trim());
            return clientes.filter((c) =>
                paraData(c.abertaEm) <= fim &&
                (statusAtual === 'todas' || c.status === statusAtual) &&
                (perfil.value === 'todos' || c.perfil === perfil.value) &&
                (!termo || normaliza(c.nome).includes(termo))
            );
        }

        function render() {
            const lista = filtrar();

            tbody.innerHTML = lista.map((c) => `
                <tr>
                    <td>
                        <div class="asset-cell">
                            <span class="asset-icon t-pink">${iconeCarteira}</span>
                            <div>
                                <strong>${c.nome}</strong>
                                <small>Carteira principal</small>
                            </div>
                        </div>
                    </td>
                    <td>${moeda(c.patrimonio)}</td>
                    <td>${c.perfil}</td>
                    <td><span class="status-badge ${c.status}">${rotulos[c.status]}</span></td>
                </tr>
            `).join('');

            vazio.hidden = lista.length > 0;
        }

        tabs.forEach((tab) => {
            tab.addEventListener('click', () => {
                tabs.forEach((t) => t.classList.remove('active'));
                tab.classList.add('active');
                statusAtual = tab.dataset.status;
                render();
            });
        });

        busca.addEventListener('input', render);
        perfil.addEventListener('change', render);

        function aplicarPeriodo(i, f) {
            inicio = i;
            fim = f;
            labelPeriodo.textContent = rotuloPeriodo(i, f);
            inputInicio.value = paraISO(i);
            inputFim.value = paraISO(f);
            erroPeriodo.hidden = true;
            fecharPopPeriodo();
            render();
        }

        function abrirPopPeriodo() {
            popPeriodo.hidden = false;
            btnPeriodo.setAttribute('aria-expanded', 'true');
        }

        function fecharPopPeriodo() {
            popPeriodo.hidden = true;
            btnPeriodo.setAttribute('aria-expanded', 'false');
        }

        const presets = {
            mes: (h) => [new Date(h.getFullYear(), h.getMonth(), 1), new Date(h.getFullYear(), h.getMonth() + 1, 0)],
            mesPassado: (h) => [new Date(h.getFullYear(), h.getMonth() - 1, 1), new Date(h.getFullYear(), h.getMonth(), 0)],
            '30d': (h) => [new Date(h.getFullYear(), h.getMonth(), h.getDate() - 29), h],
            '90d': (h) => [new Date(h.getFullYear(), h.getMonth(), h.getDate() - 89), h],
            ano: (h) => [new Date(h.getFullYear(), 0, 1), new Date(h.getFullYear(), 11, 31)]
        };

        btnPeriodo.addEventListener('click', (e) => {
            e.stopPropagation();
            popPeriodo.hidden ? abrirPopPeriodo() : fecharPopPeriodo();
        });

        popPeriodo.addEventListener('click', (e) => e.stopPropagation());

        popPeriodo.querySelectorAll('[data-preset]').forEach((btnPreset) => {
            btnPreset.addEventListener('click', () => {
                const hoje = new Date();
                hoje.setHours(0, 0, 0, 0);
                const [i, f] = presets[btnPreset.dataset.preset](hoje);
                aplicarPeriodo(i, f);
            });
        });

        $('periodoAplicar').addEventListener('click', () => {
            if (!inputInicio.value || !inputFim.value) return;
            const i = paraData(inputInicio.value);
            const f = paraData(inputFim.value);
            if (f < i) {
                erroPeriodo.hidden = false;
                return;
            }
            aplicarPeriodo(i, f);
        });

        document.addEventListener('click', fecharPopPeriodo);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') fecharPopPeriodo();
        });

        const btnExportar = $('btnExportarCarteiras');
        if (btnExportar) {
            btnExportar.dataset.exportarLigado = '1';
            btnExportar.addEventListener('click', () => {
                const lista = filtrar();
                const total = lista.reduce((soma, c) => soma + c.patrimonio, 0);

                const linhas = [
                    ['Carteiras dos clientes'],
                    ['Período', rotuloPeriodo(inicio, fim)],
                    ['Gerado em', dataHoraBR(new Date())],
                    [],
                    ['Cliente', 'Patrimônio (R$)', 'Perfil', 'Status', 'Aberta em']
                ];
                lista.forEach((c) => linhas.push([
                    c.nome,
                    c.patrimonio.toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
                    c.perfil,
                    rotulos[c.status],
                    paraData(c.abertaEm).toLocaleDateString('pt-BR')
                ]));
                linhas.push([]);
                linhas.push(['Total', total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })]);

                baixarCSV('carteiras', linhas);
            });
        }

        inputInicio.value = paraISO(inicio);
        inputFim.value = paraISO(fim);
        labelPeriodo.textContent = rotuloPeriodo(inicio, fim);
        render();
    }

    // =========================================================
    // SELETOR DE PERÍODO GLOBAL (atualiza todo dia + outras páginas)
    // =========================================================
    function iniciarSeletorPeriodo(aoMudar) {
        const btnPeriodoGlobal = $('btnPeriodo');
        const popPeriodoGlobal = $('periodoPop');
        const labelPeriodoGlobal = $('periodoLabel');
        const inputInicioGlobal = $('dataInicio');
        const inputFimGlobal = $('dataFim');
        const erroPeriodoGlobal = $('periodoErro');
        const btnAplicarGlobal = $('periodoAplicar');

        if ($('tabelaClientes') || !btnPeriodoGlobal || !popPeriodoGlobal) return null;

        const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
        const pad = (n) => String(n).padStart(2, '0');
        const paraData = (iso) => {
            const [a, m, d] = iso.split('-').map(Number);
            return new Date(a, m - 1, d);
        };
        const paraISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

        function obterHoje() {
            const d = new Date();
            d.setHours(0, 0, 0, 0);
            return d;
        }

        function mesmoDia(a, b) {
            return a.getFullYear() === b.getFullYear() &&
                a.getMonth() === b.getMonth() &&
                a.getDate() === b.getDate();
        }

        let hoje = obterHoje();
        let inicio = new Date(hoje);
        let fim = new Date(hoje);
        let modoDataHoje = true;
        let timerMeiaNoite = null;

        function rotuloPeriodo(i, f) {
            if (mesmoDia(i, f)) {
                return `${pad(i.getDate())} ${meses[i.getMonth()]} ${i.getFullYear()}`;
            }
            if (i.getFullYear() === f.getFullYear() && i.getMonth() === f.getMonth()) {
                return `${pad(i.getDate())}–${pad(f.getDate())} ${meses[f.getMonth()]} ${f.getFullYear()}`;
            }
            return `${pad(i.getDate())} ${meses[i.getMonth()]} ${i.getFullYear()} – ${pad(f.getDate())} ${meses[f.getMonth()]} ${f.getFullYear()}`;
        }

        function fechar() {
            popPeriodoGlobal.hidden = true;
            btnPeriodoGlobal.setAttribute('aria-expanded', 'false');
        }

        function aplicar(i, f, manterHoje = false) {
            inicio = new Date(i);
            fim = new Date(f);
            modoDataHoje = manterHoje;

            if (labelPeriodoGlobal) labelPeriodoGlobal.textContent = rotuloPeriodo(inicio, fim);
            if (inputInicioGlobal) inputInicioGlobal.value = paraISO(inicio);
            if (inputFimGlobal) inputFimGlobal.value = paraISO(fim);
            if (erroPeriodoGlobal) erroPeriodoGlobal.hidden = true;

            fechar();
            if (typeof aoMudar === 'function') {
                aoMudar({ inicio, fim, rotulo: rotuloPeriodo(inicio, fim) });
            }
        }

        const presets = {
            mes: (h) => [new Date(h.getFullYear(), h.getMonth(), 1), new Date(h.getFullYear(), h.getMonth() + 1, 0)],
            mesPassado: (h) => [new Date(h.getFullYear(), h.getMonth() - 1, 1), new Date(h.getFullYear(), h.getMonth(), 0)],
            '30d': (h) => [new Date(h.getFullYear(), h.getMonth(), h.getDate() - 29), h],
            '90d': (h) => [new Date(h.getFullYear(), h.getMonth(), h.getDate() - 89), h],
            ano: (h) => [new Date(h.getFullYear(), 0, 1), new Date(h.getFullYear(), 11, 31)]
        };

        btnPeriodoGlobal.addEventListener('click', (e) => {
            e.stopPropagation();
            const abrir = popPeriodoGlobal.hidden;
            popPeriodoGlobal.hidden = !abrir;
            btnPeriodoGlobal.setAttribute('aria-expanded', String(abrir));
        });

        popPeriodoGlobal.addEventListener('click', (e) => e.stopPropagation());

        popPeriodoGlobal.querySelectorAll('[data-preset]').forEach((b) => {
            b.addEventListener('click', () => {
                const ref = obterHoje();
                const [i, f] = presets[b.dataset.preset](ref);
                aplicar(i, f, false);
            });
        });

        if (btnAplicarGlobal) {
            btnAplicarGlobal.addEventListener('click', () => {
                if (!inputInicioGlobal || !inputFimGlobal || !inputInicioGlobal.value || !inputFimGlobal.value) return;
                const i = paraData(inputInicioGlobal.value);
                const f = paraData(inputFimGlobal.value);
                if (f < i) {
                    if (erroPeriodoGlobal) erroPeriodoGlobal.hidden = false;
                    return;
                }
                const ehHoje = mesmoDia(i, f) && mesmoDia(i, obterHoje());
                aplicar(i, f, ehHoje);
            });
        }

        document.addEventListener('click', fechar);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') fechar();
        });

        function agendarAtualizacaoDiaria() {
            clearTimeout(timerMeiaNoite);
            const agora = new Date();
            const proximaVirada = new Date(
                agora.getFullYear(),
                agora.getMonth(),
                agora.getDate() + 1,
                0, 0, 1, 0
            );

            timerMeiaNoite = setTimeout(() => {
                const novoHoje = obterHoje();
                if (!mesmoDia(novoHoje, hoje)) {
                    hoje = novoHoje;
                    if (modoDataHoje) {
                        aplicar(hoje, hoje, true);
                    }
                }
                agendarAtualizacaoDiaria();
            }, Math.max(1000, proximaVirada - agora));
        }

        aplicar(inicio, fim, true);
        agendarAtualizacaoDiaria();

        return { getPeriodo: () => ({ inicio, fim, rotulo: rotuloPeriodo(inicio, fim) }) };
    }

    iniciarSeletorPeriodo();

    // =========================================================
    // 3. CENTRAL DE CLIENTES (ex-script inline de clientes.html)
    // =========================================================
    const telas = document.querySelectorAll('.app-screen');
    if (telas.length > 0) {
        const titulo = $('breadcrumb-title');
        const nomes = {
            'screen-clientes': 'Central de clientes',
            'screen-detalhes': 'Detalhes do cliente',
            'screen-novo': 'Novo cliente'
        };

        document.querySelectorAll('[data-screen]').forEach((el) => {
            el.addEventListener('click', () => {
                const alvo = el.getAttribute('data-screen');
                telas.forEach((t) => t.classList.toggle('active', t.id === alvo));
                if (titulo && nomes[alvo]) titulo.textContent = nomes[alvo];
                window.scrollTo({ top: 0 });
                requestAnimationFrame(() => {
                    if (window.Chart && window.Chart.getChart) {
                        document.querySelectorAll('canvas').forEach((canvas) => {
                            const chart = window.Chart.getChart(canvas);
                            if (chart) chart.resize();
                        });
                    }
                });
            });
        });

        document.querySelectorAll('[data-tree-toggle]').forEach((botao) => {
            botao.addEventListener('click', () => {
                const item = botao.closest('[role="treeitem"]');
                const grupo = item && Array.from(item.children).find((filho) => filho.tagName === 'UL');
                if (!grupo) return;
                const expandido = botao.getAttribute('aria-expanded') === 'true';
                botao.setAttribute('aria-expanded', String(!expandido));
                botao.setAttribute('aria-label', `${expandido ? 'Expandir' : 'Recolher'} ${item.querySelector('.account-tree-node-copy strong').textContent}`);
                botao.textContent = expandido ? '+' : '−';
                item.setAttribute('aria-expanded', String(!expandido));
                grupo.hidden = expandido;
            });
        });

        const clientViewport = $('clientViewport');
        const clientTableBody = $('virtualClientTableBody');
        if (clientViewport && clientTableBody) {
            const perfis = ['Conservador', 'Moderado', 'Arrojado'];
            const statuses = ['Ativo', 'Ativo', 'Ativo', 'Em análise', 'Inativo'];
            const demonstracao = [{
                id: 1,
                name: 'Ana Luiza Martins',
                email: 'ana.martins@example.invalid',
                phone: '(11) 90000-0001',
                cpf: '***.482.***-09',
                city: 'São Paulo',
                wealth: 1240000,
                profile: 'Arrojado',
                status: 'Ativo',
                account: 'Principal · 1001-4',
                yield: 8.76,
                relationship: 2
            }];
            for (let indice = 2; indice <= 1200; indice++) {
                demonstracao.push({
                    id: indice,
                    name: `Cliente demonstrativo ${String(indice).padStart(4, '0')}`,
                    email: `cliente${String(indice).padStart(4, '0')}@example.invalid`,
                    phone: 'Não informado',
                    cpf: '***.***.***-**',
                    city: 'Não informada',
                    wealth: 50000 + ((indice * 7919) % 950000),
                    profile: perfis[indice % perfis.length],
                    status: statuses[indice % statuses.length],
                    account: `Subconta · ${String(1000 + indice).slice(-4)}-${indice % 10}`,
                    yield: ((indice * 37) % 2200) / 100 - 8,
                    relationship: indice % 9
                });
            }
            const clientSearch = $('clientSearch');
            const resultCount = $('clientCount');
            const emptySearch = $('clientSearchEmpty');
            const rowHeight = 62;
            let filteredClients = demonstracao;

            function moedaCliente(valor) {
                return Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
            }

            function renderVirtualClients() {
                const primeiro = Math.max(0, Math.floor(clientViewport.scrollTop / rowHeight) - 5);
                const quantidade = Math.ceil(clientViewport.clientHeight / rowHeight) + 10;
                const ultimo = Math.min(filteredClients.length, primeiro + quantidade);
                const antes = primeiro * rowHeight;
                const depois = Math.max(0, (filteredClients.length - ultimo) * rowHeight);
                const spacer = (altura) => altura
                    ? `<tr class="virtual-spacer" aria-hidden="true"><td colspan="6" style="height:${altura}px"></td></tr>`
                    : '';
                const linhas = filteredClients.slice(primeiro, ultimo).map((cliente) => {
                    const initials = cliente.name.split(/\s+/).slice(0, 2).map((parte) => parte[0]).join('').toLocaleUpperCase('pt-BR');
                    const statusClass = cliente.status === 'Ativo' ? 'ativo' : cliente.status === 'Em análise' ? 'analise' : 'inativo';
                    return `<tr>
                        <td><div class="virtual-client-name"><span class="user-avatar-circle">${initials}</span><div><strong>${cliente.name}</strong><small>${cliente.email}</small></div></div></td>
                        <td><span class="status-badge ${statusClass}">${cliente.status}</span></td>
                        <td>${moedaCliente(cliente.wealth)}</td>
                        <td>${cliente.profile}</td>
                        <td>${cliente.account}</td>
                        <td><button type="button" class="virtual-client-open" data-client-open="${cliente.id}">Ver</button></td>
                    </tr>`;
                }).join('');
                clientTableBody.innerHTML = `${spacer(antes)}${linhas}${spacer(depois)}`;
                if (resultCount) resultCount.textContent = filteredClients.length === demonstracao.length
                    ? demonstracao.length.toLocaleString('pt-BR')
                    : `${filteredClients.length.toLocaleString('pt-BR')} de ${demonstracao.length.toLocaleString('pt-BR')}`;
                if (emptySearch) emptySearch.hidden = filteredClients.length > 0;
            }

            clientViewport.addEventListener('scroll', renderVirtualClients, { passive: true });
            clientSearch.addEventListener('input', () => {
                const termo = clientSearch.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
                filteredClients = demonstracao.filter((cliente) =>
                    `${cliente.name} ${cliente.account}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(termo)
                );
                clientViewport.scrollTop = 0;
                renderVirtualClients();
            });
            clientTableBody.addEventListener('click', (evento) => {
                const botao = evento.target.closest('[data-client-open]');
                if (!botao) return;
                const cliente = demonstracao.find((item) => item.id === Number(botao.dataset.clientOpen));
                if (!cliente) return;
                $('clientDetailName').textContent = cliente.name;
                $('clientDetailWealth').textContent = moedaCliente(cliente.wealth);
                $('clientDetailYield').textContent = `${cliente.yield >= 0 ? '+' : ''}${cliente.yield.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
                $('clientDetailYield').classList.remove('rent-negative', 'rent-positive');
                $('clientDetailYield').classList.add(cliente.yield >= 0 ? 'rent-positive' : 'rent-negative');
                $('clientDetailEmail').textContent = cliente.email;
                $('clientDetailPhone').textContent = cliente.phone;
                $('clientDetailCpf').textContent = cliente.cpf;
                $('clientDetailCity').textContent = cliente.city;
                $('clientDetailProfileText').textContent = cliente.profile;
                $('clientDetailProfile').textContent = `${cliente.account} · carteira demonstrativa`;
                $('clientDetailRelationship').textContent = `${cliente.relationship} anos`;
                $('clientDetailStatus').textContent = cliente.status;
                $('clientDetailStatus').className = `status-badge ${cliente.status === 'Ativo' ? 'ativo' : cliente.status === 'Em análise' ? 'analise' : 'inativo'}`;
                $('breadcrumb-title').textContent = 'Detalhes do cliente';
                telas.forEach((tela) => tela.classList.toggle('active', tela.id === 'screen-detalhes'));
                window.scrollTo({ top: 0 });
            });
            renderVirtualClients();
            const clientListDisclosure = document.querySelector('.client-list-disclosure');
            if (clientListDisclosure) {
                clientListDisclosure.addEventListener('toggle', () => {
                    if (clientListDisclosure.open) requestAnimationFrame(renderVirtualClients);
                });
            }
        }
    }

    const candleGroup = $('portfolioCandles');
    if (candleGroup) {
        const candles = [
            [108, 116, 102, 112], [112, 121, 109, 118], [118, 124, 111, 114],
            [114, 120, 106, 109], [109, 117, 103, 115], [115, 127, 112, 124],
            [124, 130, 116, 119], [119, 125, 111, 114], [114, 123, 108, 121],
            [121, 134, 118, 130], [130, 137, 122, 126], [126, 133, 119, 131]
        ];
        const minimum = 100;
        const maximum = 140;
        const y = (valor) => 190 - ((valor - minimum) / (maximum - minimum)) * 150;
        const svgNamespace = 'http://www.w3.org/2000/svg';
        candles.forEach((valores, indice) => {
            const [abertura, maxima, minima, fechamento] = valores;
            const x = 48 + indice * 39;
            const subiu = fechamento >= abertura;
            const classe = subiu ? 'portfolio-candle-up' : 'portfolio-candle-down';
            const wick = document.createElementNS(svgNamespace, 'line');
            wick.setAttribute('x1', String(x + 6));
            wick.setAttribute('x2', String(x + 6));
            wick.setAttribute('y1', String(y(maxima)));
            wick.setAttribute('y2', String(y(minima)));
            wick.setAttribute('class', `portfolio-candle-wick ${classe}`);
            const body = document.createElementNS(svgNamespace, 'rect');
            body.setAttribute('x', String(x));
            body.setAttribute('y', String(y(Math.max(abertura, fechamento))));
            body.setAttribute('width', '12');
            body.setAttribute('height', String(Math.max(3, Math.abs(y(abertura) - y(fechamento)))));
            body.setAttribute('class', classe);
            const title = document.createElementNS(svgNamespace, 'title');
            title.textContent = `Período ${indice + 1}: abertura ${abertura}, máxima ${maxima}, mínima ${minima}, fechamento ${fechamento}`;
            body.appendChild(title);
            candleGroup.append(wick, body);
        });
    }

    const profitRange = $('profitChartRange');
    const profitChartBars = $('profitChartBars');
    if (profitRange && profitChartBars) {
        const monthlyResults = [
            { month: 'Out', height: 44 },
            { month: 'Nov', height: 39 },
            { month: 'Dez', height: 47 },
            { month: 'Jan', height: 42 },
            { month: 'Fev', height: 54 },
            { month: 'Mar', height: 35 },
            { month: 'Abr', height: 45 },
            { month: 'Mai', height: 38 },
            { month: 'Jun', height: 58 },
            { month: 'Jul', height: 52 },
            { month: 'Ago', height: 65 },
            { month: 'Set', height: 85, valueLabel: 'R$ 96k' }
        ];

        function renderProfitChart() {
            const quantidade = Number(profitRange.value);
            const registros = monthlyResults.slice(-quantidade);
            profitChartBars.innerHTML = registros.map((registro, indice) => `
                <div class="bar-col">
                    <div class="bar${indice === registros.length - 1 ? ' highlight' : ''}" style="height:${registro.height}%">
                        ${registro.valueLabel ? `<span class="bar-tooltip">${registro.valueLabel}</span>` : ''}
                        <span>${registro.month}</span>
                    </div>
                </div>
            `).join('');
            profitChartBars.setAttribute(
                'aria-label',
                `Resultado mensal demonstrativo dos últimos ${quantidade} meses. Setembro: R$ 96 mil.`
            );
        }

        profitRange.addEventListener('change', renderProfitChart);
        renderProfitChart();
    }

    const allocationDonut = $('allocationDonut');
    const allocationCenterPercent = $('allocationCenterPercent');
    const allocationCenterLabel = $('allocationCenterLabel');
    const allocationCategories = Array.from(document.querySelectorAll('[data-allocation-category]'));
    if (allocationDonut && allocationCenterPercent && allocationCenterLabel && allocationCategories.length) {
        const allocationColors = ['var(--primary-pink)', 'var(--pink-deep)', 'var(--purple-chart)', 'var(--chart-lilac)'];
        const allocationMutedColors = ['var(--purple-medium)', 'var(--lilac-soft)', 'var(--brand-purple-raised)', 'var(--text-muted-on-dark)'];
        const allocationPercents = allocationCategories.map((item) => Number(item.dataset.percent));
        let selectedAllocation = null;
        let previewAllocation = null;

        function renderAllocation() {
            const active = previewAllocation || selectedAllocation;
            allocationCategories.forEach((item) => {
                item.setAttribute('aria-pressed', String(item === selectedAllocation));
            });
            allocationDonut.classList.toggle('is-interacting', Boolean(active));

            if (!active) {
                allocationCenterPercent.textContent = '100%';
                allocationCenterLabel.textContent = 'alocado';
                allocationDonut.setAttribute('aria-label', 'Renda fixa 48%, Fundos 26%, Ações 18%, Caixa 8%');
                allocationDonut.style.removeProperty('background');
                allocationDonut.style.removeProperty('--allocation-rotation');
                allocationDonut.style.removeProperty('--allocation-counter-rotation');
                return;
            }

            const percent = Number(active.dataset.percent);
            const activeIndex = allocationCategories.indexOf(active);
            const percentualAntes = allocationPercents.slice(0, activeIndex).reduce((total, item) => total + item, 0);
            const rotation = -((percentualAntes + percent / 2) * 3.6);
            allocationDonut.style.setProperty('--allocation-rotation', `${rotation}deg`);
            allocationDonut.style.setProperty('--allocation-counter-rotation', `${-rotation}deg`);
            allocationCenterPercent.textContent = `${percent}%`;
            allocationCenterLabel.textContent = active.dataset.label;
            allocationDonut.setAttribute('aria-label', `${active.dataset.label}: ${percent}% da carteira`);

            let acumulado = 0;
            const stops = allocationCategories.map((item, index) => {
                const inicio = acumulado;
                acumulado += allocationPercents[index];
                const cor = item === active ? allocationColors[index] : allocationMutedColors[index];
                return `${cor} ${inicio}% ${acumulado}%`;
            });
            allocationDonut.style.background = `conic-gradient(${stops.join(', ')})`;
        }

        allocationCategories.forEach((item) => {
            item.addEventListener('pointerenter', () => {
                previewAllocation = item;
                renderAllocation();
            });
            item.addEventListener('pointerleave', () => {
                previewAllocation = null;
                renderAllocation();
            });
            item.addEventListener('focus', () => {
                previewAllocation = item;
                renderAllocation();
            });
            item.addEventListener('blur', () => {
                previewAllocation = null;
                renderAllocation();
            });
            item.addEventListener('click', () => {
                selectedAllocation = selectedAllocation === item ? null : item;
                previewAllocation = null;
                renderAllocation();
            });
        });
        renderAllocation();
    }

    const distributionCategories = $('distributionCategories');
    const distributionSelection = $('distributionSelection');
    if (distributionCategories && distributionSelection) {
        const categories = Array.from(distributionCategories.querySelectorAll('[data-dist-category]'));
        const formatoMoedaDistribuicao = new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL',
            maximumFractionDigits: 0
        });
        let selectedCategory = null;

        function mostrarDistribuicao(categoria) {
            if (!categoria) {
                distributionSelection.textContent = 'Total acompanhado: R$ 4.280.000 (100%).';
                return;
            }
            const valor = Number(categoria.dataset.value);
            const percentual = Number(categoria.dataset.percent);
            if (!Number.isFinite(valor) || !Number.isFinite(percentual)) return;
            distributionSelection.textContent = `${categoria.dataset.label}: ${percentual}% do total, aproximadamente ${formatoMoedaDistribuicao.format(valor)}.`;
        }

        categories.forEach((categoria) => {
            categoria.addEventListener('pointerenter', () => mostrarDistribuicao(categoria));
            categoria.addEventListener('pointerleave', () => mostrarDistribuicao(selectedCategory));
            categoria.addEventListener('focus', () => mostrarDistribuicao(categoria));
            categoria.addEventListener('blur', () => mostrarDistribuicao(selectedCategory));
            categoria.addEventListener('click', () => {
                selectedCategory = selectedCategory === categoria ? null : categoria;
                categories.forEach((item) => {
                    item.setAttribute('aria-pressed', String(item === selectedCategory));
                });
                mostrarDistribuicao(selectedCategory);
            });
        });
    }

    // =========================================================
    // 4. AUTENTICAÇÃO (ex-autenticacao.js)
    // =========================================================
    function mostrarErroAuth(campoId, mensagem) {
        const input = $(campoId);
        const erro = $('erro-' + campoId);
        if (input && input.closest('.input-field-wrapper')) {
            input.closest('.input-field-wrapper').classList.add('invalid');
        }
        if (erro) {
            erro.textContent = mensagem;
            erro.classList.add('visible');
        }
    }

    function limparErroAuth(campoId) {
        const input = $(campoId);
        const erro = $('erro-' + campoId);
        if (input && input.closest('.input-field-wrapper')) {
            input.closest('.input-field-wrapper').classList.remove('invalid');
        }
        if (erro) {
            erro.textContent = '';
            erro.classList.remove('visible');
        }
    }

    function emailValido(email) {
        return email.trim().length > 0;
    }

    function cpfValido(valor) {
        return valor.replace(/\D/g, '').length === 11;
    }

    document.querySelectorAll('.auth-form input').forEach((input) => {
        input.addEventListener('input', () => limparErroAuth(input.id));
        input.addEventListener('change', () => limparErroAuth(input.id));
    });

    document.querySelectorAll('.eye-btn[data-target]').forEach((botao) => {
        botao.addEventListener('click', () => {
            const campo = $(botao.dataset.target);
            if (!campo) return;
            const mostrar = campo.type === 'password';
            campo.type = mostrar ? 'text' : 'password';
            botao.textContent = mostrar ? '👁️‍🗨️' : '👁️';
        });
    });

    document.querySelectorAll('[data-mask]').forEach((campo) => {
        campo.addEventListener('input', () => {
            let v = campo.value.replace(/\D/g, '');

            if (campo.dataset.mask === 'cpf') {
                v = v.slice(0, 11);
                v = v.replace(/^(\d{3})(\d)/, '$1.$2')
                    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
                    .replace(/\.(\d{3})(\d)/, '.$1-$2');
            }

            if (campo.dataset.mask === 'telefone') {
                v = v.slice(0, 11);
                if (v.length > 10) {
                    v = v.replace(/^(\d{2})(\d{5})(\d{0,4}).*/, '($1) $2-$3');
                } else if (v.length > 6) {
                    v = v.replace(/^(\d{2})(\d{4})(\d{0,4}).*/, '($1) $2-$3');
                } else if (v.length > 2) {
                    v = v.replace(/^(\d{2})(\d{0,5})/, '($1) $2');
                } else if (v.length > 0) {
                    v = v.replace(/^(\d{0,2})/, '($1');
                }
            }

            campo.value = v;
        });
    });

    const senhaCadastro = $('senha');
    const barras = $('forcaBarras');
    const textoForca = $('forcaTexto');

    function calcularForca(valor) {
        return valor.length === 0 ? 0 : Math.min(4, Math.ceil(valor.length / 2));
    }

    if (senhaCadastro && barras && textoForca) {
        const rotulos = [
            'Use pelo menos 8 caracteres.',
            'Continue digitando',
            'Continue digitando',
            'Quase lá: mínimo de 8 caracteres.',
            'Tamanho mínimo atingido.'
        ];

        senhaCadastro.addEventListener('input', () => {
            const nivel = calcularForca(senhaCadastro.value);
            barras.className = 'strength-bars' + (nivel ? ' level-' + nivel : '');
            textoForca.textContent = rotulos[nivel];
        });
    }

    const formCadastro = $('formCadastro');
    if (formCadastro) {
        formCadastro.addEventListener('submit', async (e) => {
            e.preventDefault();
            let valido = true;

            const nome = $('nome').value.trim();
            const nomeInstituicao = $('instituicao').value.trim();
            const cargo = $('cargo').value;
            const email = $('email').value.trim();
            const cpf = $('cpf').value;
            const celular = $('celular').value.replace(/\D/g, '');
            const valorSenha = $('senha').value;
            const confirmar = $('confirmarSenha').value;

            if (nome.length < 2) {
                mostrarErroAuth('nome', 'Informe seu nome.');
                valido = false;
            }
            if (nomeInstituicao.length < 2) {
                mostrarErroAuth('instituicao', 'Informe o nome da instituição.');
                valido = false;
            }
            if (!emailValido(email)) {
                mostrarErroAuth('email', 'Informe seu e-mail.');
                valido = false;
            }
            if (!cpfValido(cpf)) {
                mostrarErroAuth('cpf', 'Informe exatamente 11 dígitos numéricos.');
                valido = false;
            }
            if (celular.length < 10) {
                mostrarErroAuth('celular', 'Informe um celular com DDD.');
                valido = false;
            }
            if (valorSenha.length < 8) {
                mostrarErroAuth('senha', 'Use pelo menos 8 caracteres.');
                valido = false;
            }
            if (confirmar !== valorSenha || confirmar === '') {
                mostrarErroAuth('confirmarSenha', 'As senhas não coincidem.');
                valido = false;
            }
            if (!$('termos').checked) {
                const erroTermos = $('erro-termos');
                erroTermos.textContent = 'Você precisa aceitar os termos para continuar.';
                erroTermos.classList.add('visible');
                valido = false;
            }

            if (!valido) {
                const primeiro = formCadastro.querySelector('.invalid input');
                if (primeiro) primeiro.focus();
                return;
            }

            if (!store || !window.nexusHashPassword) {
                mostrarAvisoGlobal('O armazenamento global não foi iniciado. Recarregue a página e confira a conexão com as dependências.', 'error');
                return;
            }
            if (store.getState().manager) {
                mostrarAvisoGlobal('Ja existe um gerente cadastrado neste navegador. Entre com essa conta.', 'error');
                return;
            }

            const botaoCadastro = formCadastro.querySelector('[type="submit"]');
            if (botaoCadastro) botaoCadastro.disabled = true;
            try {
                const credentials = await window.nexusHashPassword(valorSenha);
                store.dispatch({
                    type: 'REGISTER_ACCOUNT',
                    manager: {
                        name: nome,
                        email: email.toLocaleLowerCase('pt-BR'),
                        cpf: cpf.replace(/\D/g, ''),
                        phone: celular,
                        role: cargo,
                        credentials
                    },
                    institution: { name: nomeInstituicao }
                });
                $('nomeBoasVindas').textContent = nome.split(/\s+/)[0];
                $('instituicaoBoasVindas').textContent = nomeInstituicao;
                $('emailBoasVindas').textContent = email;
                $('cadastroConteudo').style.display = 'none';
                $('cadastroSucesso').classList.add('visible');
            } catch (erroCadastro) {
                console.error('Não foi possível concluir o cadastro local.', erroCadastro);
                mostrarAvisoGlobal(erroCadastro.message || 'Não foi possível salvar o cadastro neste navegador.', 'error');
                if (botaoCadastro) botaoCadastro.disabled = false;
            }
        });

        $('termos').addEventListener('change', () => {
            const erroTermos = $('erro-termos');
            erroTermos.textContent = '';
            erroTermos.classList.remove('visible');
        });
    }

    const formEsqueci = $('formEsqueci');
    if (formEsqueci) {
        const btnReenviar = $('btnReenviar');
        let contador = null;

        function iniciarEspera(segundos) {
            let restante = segundos;
            btnReenviar.disabled = true;
            btnReenviar.textContent = `Reenviar e-mail (${restante}s)`;

            clearInterval(contador);
            contador = setInterval(() => {
                restante--;
                if (restante <= 0) {
                    clearInterval(contador);
                    btnReenviar.disabled = false;
                    btnReenviar.textContent = 'Reenviar e-mail';
                } else {
                    btnReenviar.textContent = `Reenviar e-mail (${restante}s)`;
                }
            }, 1000);
        }

        formEsqueci.addEventListener('submit', (e) => {
            e.preventDefault();
            const email = $('emailRecuperacao').value.trim();

            if (!emailValido(email)) {
                mostrarErroAuth('emailRecuperacao', 'Informe um e-mail válido.');
                $('emailRecuperacao').focus();
                return;
            }

            $('emailEnviado').textContent = email;
            $('esqueciConteudo').style.display = 'none';
            $('esqueciSucesso').classList.add('visible');
            iniciarEspera(30);
        });

        btnReenviar.addEventListener('click', () => {
            iniciarEspera(30);
        });
    }

    // =========================================================
    // 5. CENTRAL DE AJUDA (ex-ajuda.js)
    // =========================================================
    const btnVoltar = $('btnVoltar');
    if (btnVoltar) {
        btnVoltar.addEventListener('click', (e) => {
            if (window.history.length > 1) {
                e.preventDefault();
                window.history.back();
            }
        });
    }

    const itensFaq = Array.from(document.querySelectorAll('.faq-item'));
    const chipsFaq = Array.from(document.querySelectorAll('.help-chip'));
    const buscaAjuda = $('buscaAjuda');
    const vazioFaq = $('faqVazio');
    const contadorFaq = $('faqContador');

    if (itensFaq.length > 0 && buscaAjuda) {
        let categoriaFaq = 'todos';

        const normalizarFaq = (texto) =>
            texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

        itensFaq.forEach((item) => {
            item.dataset.texto = normalizarFaq(item.textContent);
        });

        function filtrarFaq() {
            const palavras = normalizarFaq(buscaAjuda.value.trim()).split(/\s+/).filter(Boolean);
            let visiveis = 0;

            itensFaq.forEach((item) => {
                const okCategoria = categoriaFaq === 'todos' || item.dataset.cat === categoriaFaq;
                const okBusca = palavras.every((p) => item.dataset.texto.includes(p));
                const mostrar = okCategoria && okBusca;
                item.hidden = !mostrar;
                if (mostrar) visiveis++;
            });

            if (vazioFaq) vazioFaq.hidden = visiveis !== 0;
            if (contadorFaq) {
                contadorFaq.textContent = visiveis === 1 ? '1 resultado' : `${visiveis} resultados`;
            }
        }

        chipsFaq.forEach((chip) => {
            chip.addEventListener('click', () => {
                categoriaFaq = chip.dataset.cat;
                chipsFaq.forEach((c) => {
                    const ativo = c === chip;
                    c.classList.toggle('active', ativo);
                    c.setAttribute('aria-pressed', ativo ? 'true' : 'false');
                });
                filtrarFaq();
            });
        });

        buscaAjuda.addEventListener('input', filtrarFaq);

        const formBusca = $('formBusca');
        if (formBusca) {
            formBusca.addEventListener('submit', (e) => {
                e.preventDefault();
                filtrarFaq();
                const duvidas = $('duvidas');
                if (duvidas) duvidas.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }

        function abrirPeloEndereco() {
            if (!window.location.hash.startsWith('#faq-')) return;
            const alvo = document.querySelector(window.location.hash);
            if (alvo && alvo.tagName === 'DETAILS') {
                buscaAjuda.value = '';
                categoriaFaq = 'todos';
                chipsFaq.forEach((c) => {
                    const ativo = c.dataset.cat === 'todos';
                    c.classList.toggle('active', ativo);
                    c.setAttribute('aria-pressed', ativo ? 'true' : 'false');
                });
                filtrarFaq();
                alvo.open = true;
                alvo.scrollIntoView({ block: 'center' });
            }
        }

        filtrarFaq();
        abrirPeloEndereco();
        window.addEventListener('hashchange', abrirPeloEndereco);
    }

    const formContato = $('formContato');
    if (formContato) {
        function mostrarErroContato(id, mensagem) {
            const campo = $(id);
            const erro = $('erro-' + id);
            campo.closest('.input-field-wrapper').classList.add('invalid');
            erro.textContent = mensagem;
            erro.classList.add('visible');
        }

        function limparErroContato(id) {
            const campo = $(id);
            const erro = $('erro-' + id);
            campo.closest('.input-field-wrapper').classList.remove('invalid');
            erro.textContent = '';
            erro.classList.remove('visible');
        }

        ['contatoNome', 'contatoEmail', 'contatoAssunto', 'contatoMensagem'].forEach((id) => {
            $(id).addEventListener('input', () => limparErroContato(id));
            $(id).addEventListener('change', () => limparErroContato(id));
        });

        formContato.addEventListener('submit', (e) => {
            e.preventDefault();
            let valido = true;

            const nome = $('contatoNome').value.trim();
            const email = $('contatoEmail').value.trim();
            const assunto = $('contatoAssunto').value;
            const mensagem = $('contatoMensagem').value.trim();

            if (nome.length < 3) {
                mostrarErroContato('contatoNome', 'Informe seu nome.');
                valido = false;
            }
            if (!emailValido(email)) {
                mostrarErroContato('contatoEmail', 'Informe um e-mail válido.');
                valido = false;
            }
            if (!assunto) {
                mostrarErroContato('contatoAssunto', 'Escolha um assunto.');
                valido = false;
            }
            if (mensagem.length < 10) {
                mostrarErroContato('contatoMensagem', 'Conte um pouco mais (mínimo de 10 caracteres).');
                valido = false;
            }

            if (!valido) {
                const primeiro = formContato.querySelector('.invalid input, .invalid select, .invalid textarea');
                if (primeiro) primeiro.focus();
                return;
            }

            $('contatoEmailEnviado').textContent = email;
            $('contatoFormWrap').hidden = true;
            $('contatoSucesso').classList.add('visible');
        });

        $('btnNovaMensagem').addEventListener('click', () => {
            formContato.reset();
            $('contatoSucesso').classList.remove('visible');
            $('contatoFormWrap').hidden = false;
            $('contatoNome').focus();
        });
    }

    // =========================================================
    // 6. MOVIMENTAÇÕES: LISTA, PAGINAÇÃO, ÚLTIMA MOVIMENTAÇÃO E CSV
    // =========================================================
    const tbodyMov = $('tabelaMovimentacoes');
    if (tbodyMov) {
        const TOTAL = 128;
        const POR_PAGINA = 5;
        const PAGINAS = Math.ceil(TOTAL / POR_PAGINA);

        const tipos = {
            compra: { rotulo: 'Compra', icone: 'buy' },
            venda: { rotulo: 'Venda', icone: 'sell' },
            rolagem: { rotulo: 'Rolagem', icone: 'roll' }
        };

        const movimentacoes = [
            { ativo: 'Tesouro IPCA+ 2035', categoria: 'Renda fixa · Tesouro Direto', data: '2026-09-30', tipo: 'compra', valor: 25000, icone: 'bank', cor: 't-mint', cliente: 'Ana Luiza Martins' },
            { ativo: 'PETR4', categoria: 'Ações · Petrobras PN', data: '2026-09-29', tipo: 'venda', valor: 7700, icone: 'stock', cor: 't-pink' },
            { ativo: 'CDB Banco Prisma', categoria: 'Renda fixa · 112% do CDI', data: '2026-09-28', tipo: 'rolagem', valor: 40000, icone: 'cdb', cor: 't-lilac' },
            { ativo: 'Fundo Aurora Macro', categoria: 'Fundos · Multimercado', data: '2026-09-25', tipo: 'compra', valor: 15000, icone: 'layers', cor: 't-mint' },
            { ativo: 'Tesouro Prefixado 2029', categoria: 'Renda fixa · Tesouro Direto', data: '2026-09-24', tipo: 'rolagem', valor: 18500, icone: 'bank', cor: 't-lilac' }
        ];

        const moeda = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const dataBR = (iso) => iso.split('-').reverse().join('/');
        const usarIcone = (use, nome) => use.setAttribute('href', `#i-${nome}`);

        const modeloLinha = $('modeloLinhaMov');
        const modeloPagina = $('modeloPaginaMov');
        const modeloReticencias = $('modeloReticenciasMov');
        const listaPaginas = $('movPaginas');
        const btnAnterior = $('movAnterior');
        const btnProxima = $('movProxima');

        let paginaAtual = 1;

        // Mock: nas demais páginas repete os mesmos itens. Troque por fetch('/api/movimentacoes?pagina=N').
        const buscarPagina = () => movimentacoes;

        function renderLinhas() {
            const fragmento = document.createDocumentFragment();

            buscarPagina(paginaAtual).forEach((m) => {
                const linha = modeloLinha.content.cloneNode(true);
                const campo = (nome) => linha.querySelector(`[data-campo="${nome}"]`);

                campo('iconeAtivo').classList.add(m.cor);
                usarIcone(campo('iconeUse'), m.icone);
                campo('ativo').textContent = m.ativo;
                campo('categoria').textContent = m.categoria;
                campo('data').textContent = dataBR(m.data);
                campo('tipoWrap').classList.add(m.tipo);
                usarIcone(campo('tipoIconeUse'), tipos[m.tipo].icone);
                campo('tipo').textContent = tipos[m.tipo].rotulo;
                campo('valor').textContent = moeda(m.valor);

                fragmento.appendChild(linha);
            });

            tbodyMov.replaceChildren(fragmento);

            const primeiro = (paginaAtual - 1) * POR_PAGINA + 1;
            const ultimo = Math.min(paginaAtual * POR_PAGINA, TOTAL);
            $('movIntervalo').textContent = `Exibindo ${primeiro}–${ultimo} de ${TOTAL} movimentações`;
        }

        function listaDePaginas() {
            if (PAGINAS <= 5) return Array.from({ length: PAGINAS }, (_, i) => i + 1);
            if (paginaAtual <= 2) return [1, 2, 3, '…', PAGINAS];
            if (paginaAtual >= PAGINAS - 1) return [1, '…', PAGINAS - 2, PAGINAS - 1, PAGINAS];
            return [1, '…', paginaAtual, '…', PAGINAS];
        }

        function renderPaginacao() {
            const fragmento = document.createDocumentFragment();

            listaDePaginas().forEach((p) => {
                if (p === '…') {
                    fragmento.appendChild(modeloReticencias.content.cloneNode(true));
                    return;
                }
                const botao = modeloPagina.content.firstElementChild.cloneNode(true);
                botao.textContent = p;
                botao.dataset.pagina = p;
                if (p === paginaAtual) {
                    botao.classList.add('active');
                    botao.setAttribute('aria-current', 'page');
                }
                fragmento.appendChild(botao);
            });

            listaPaginas.replaceChildren(fragmento);
            btnAnterior.disabled = paginaAtual === 1;
            btnProxima.disabled = paginaAtual === PAGINAS;
        }

        function irParaPagina(p) {
            paginaAtual = Math.min(Math.max(p, 1), PAGINAS);
            renderLinhas();
            renderPaginacao();
        }

        listaPaginas.addEventListener('click', (e) => {
            const botao = e.target.closest('[data-pagina]');
            if (botao) irParaPagina(Number(botao.dataset.pagina));
        });
        btnAnterior.addEventListener('click', () => irParaPagina(paginaAtual - 1));
        btnProxima.addEventListener('click', () => irParaPagina(paginaAtual + 1));

        function renderUltima() {
            const m = movimentacoes[0];
            $('ultimaIconeWrap').classList.add(m.cor);
            usarIcone($('ultimaIcone'), m.icone);
            $('ultimaAtivo').textContent = m.ativo;
            $('ultimaCategoria').textContent = m.categoria;
            $('ultimaValor').textContent = moeda(m.valor);
            $('ultimaCliente').textContent = m.cliente;
            const gerenteAtual = store && store.getState().manager;
            $('ultimaResponsavel').textContent = gerenteAtual ? gerenteAtual.name : 'Gerente da instituição';
            $('ultimaTipoWrap').classList.add(m.tipo);
            usarIcone($('ultimaTipoIcone'), tipos[m.tipo].icone);
            $('ultimaTipo').textContent = tipos[m.tipo].rotulo;
        }

        // Exportar relatório
        document.querySelectorAll('[data-exportar="movimentacoes"]').forEach((botao) => {
            botao.dataset.exportarLigado = '1';
            botao.addEventListener('click', () => {
                const total = movimentacoes.reduce((soma, m) => soma + m.valor, 0);

                const linhas = [
                    ['Movimentações recentes'],
                    ['Gerado em', dataHoraBR(new Date())],
                    [],
                    ['Ativo', 'Categoria', 'Data', 'Tipo', 'Valor (R$)']
                ];
                movimentacoes.forEach((m) => linhas.push([
                    m.ativo,
                    m.categoria,
                    dataBR(m.data),
                    tipos[m.tipo].rotulo,
                    m.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })
                ]));
                linhas.push([]);
                linhas.push(['Total', '', '', '', total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })]);

                baixarCSV('movimentacoes', linhas);
            });
        });

        // Menu lateral recolhível (usa toggleSidebar() do topo do arquivo)
        if (btn) btn.addEventListener('click', toggleSidebar);

        $('movTotal').textContent = TOTAL;
        renderLinhas();
        renderPaginacao();
        renderUltima();
    }

    // =========================================================
    // 7. EXPORTAR RELATÓRIO EM TODAS AS PÁGINAS
    // =========================================================
    document.querySelectorAll('[data-exportar], .btn-pink-solid').forEach((botao) => {
        const ehExportar = botao.hasAttribute('data-exportar') || /exportar/i.test(botao.textContent);
        if (!ehExportar || botao.dataset.exportarLigado) return;
        botao.dataset.exportarLigado = '1';

        botao.addEventListener('click', () => {
            let titulo;
            let linhas;

            if (botao.dataset.exportarTabela) {
                const tabela = $(botao.dataset.exportarTabela);
                titulo = (tabela && tabela.dataset.titulo) || document.title;
                linhas = tabela ? montarRelatorio(titulo, [blocoDaTabela(tabela)]) : [];
            } else {
                const relatorio = relatorioDaPagina();
                titulo = relatorio.titulo;
                linhas = relatorio.linhas;
            }

            // só cabeçalho (título + "Gerado em") = nada para exportar
            if (linhas.length <= 2) {
                alert('Não há dados para exportar nesta página.');
                return;
            }
            baixarCSV(slug(titulo), linhas);
        });
    });

    // =========================================================
    // 8. INVESTIMENTOS: ATIVOS, FILTROS, PAGINAÇÃO E CALCULADORAS
    // =========================================================
    const tbodyInvest = $('tabelaAtivosInvest');
    if (tbodyInvest) {
        const TOTAL_ATIVOS = 32;
        const POR_PAGINA_INV = 8;
        const PAGINAS_INV = Math.ceil(TOTAL_ATIVOS / POR_PAGINA_INV);

        const ativosBase = [
            { nome: 'Tesouro IPCA+ 2035', sub: 'Tesouro Direto · IPCA + 6,10% a.a.', cat: 'Renda fixa', valor: 840200, rent: 8.42, liquidez: 'D+1', cor: 't-pink', icone: 'bank' },
            { nome: 'Fundo Aurora Macro', sub: 'Aurora Asset · Multimercado', cat: 'Fundos', valor: 524900, rent: 12.18, liquidez: 'D+30', cor: 't-lilac', icone: 'layers' },
            { nome: 'PETR4', sub: 'Petrobras · Preferencial', cat: 'Ações', valor: 318400, rent: 4.76, liquidez: 'D+2', cor: 't-pink', icone: 'trend' },
            { nome: 'CDB Banco Prisma', sub: 'Banco Prisma · 112% do CDI', cat: 'Renda fixa', valor: 286000, rent: 6.91, liquidez: 'Diária', cor: 't-pink', icone: 'bank' },
            { nome: 'Tesouro Prefixado 2029', sub: 'Tesouro Direto · Prefixado', cat: 'Renda fixa', valor: 245600, rent: 7.24, liquidez: 'D+1', cor: 't-pink', icone: 'bank' },
            { nome: 'Fundo Horizonte Crédito', sub: 'Horizonte Asset · Crédito privado', cat: 'Fundos', valor: 218300, rent: 9.15, liquidez: 'D+15', cor: 't-lilac', icone: 'layers' },
            { nome: 'VALE3', sub: 'Vale · Ordinária', cat: 'Ações', valor: 186400, rent: -1.28, liquidez: 'D+2', cor: 't-pink', icone: 'trend' },
            { nome: 'ITUB4', sub: 'Itaú Unibanco · Preferencial', cat: 'Ações', valor: 148700, rent: 6.32, liquidez: 'D+2', cor: 't-pink', icone: 'trend' }
        ];

        const iconesSvg = {
            bank: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>`,
            layers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
            trend: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
        };

        const buscaInput = $('buscaAtivo');
        const liquidezSelect = $('filtroLiquidez');
        const catTabs = document.querySelectorAll('#categoriaTabs .tab');
        const vazioBox = $('vazioAtivosInvest');
        const paginasBox = $('investPaginas');
        const btnAnt = $('investAnterior');
        const btnProx = $('investProxima');

        let catAtual = 'todos';
        let pagAtual = 1;

        const moedaInteira = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
        const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

        function formatarRent(r) {
            const sinal = r >= 0 ? '+' : '−';
            const abs = Math.abs(r).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return `${sinal}${abs}%`;
        }

        const formatarMoeda = (valor) => Number(valor || 0).toLocaleString('pt-BR', {
            style: 'currency',
            currency: 'BRL',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        const formatarPercentual = (valor) => `${Number(valor || 0).toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })}%`;
        const chartTheme = getComputedStyle(document.documentElement);
        const chartPalette = {
            dark: chartTheme.getPropertyValue('--brand-purple').trim(),
            pink: chartTheme.getPropertyValue('--primary-pink').trim(),
            deepPink: chartTheme.getPropertyValue('--pink-deep').trim(),
            purple: chartTheme.getPropertyValue('--purple-chart').trim(),
            lilac: chartTheme.getPropertyValue('--chart-lilac').trim(),
            text: chartTheme.getPropertyValue('--purple-medium').trim(),
            grid: chartTheme.getPropertyValue('--chart-grid').trim(),
            white: chartTheme.getPropertyValue('--color-white').trim()
        };
        let marketData = store ? store.getState().indicators : null;
        let projectionChart = null;
        let rateHistoryChart = null;
        let loanChart = null;
        let ultimaSimulacao = null;

        function desenharGrafico(chart, canvas, config) {
            if (!canvas || !window.Chart) {
                if (canvas) console.error('Chart.js nao foi carregado; os graficos de mercado e simulacao nao estao disponiveis.');
                return chart;
            }
            if (chart) {
                chart.data = config.data;
                chart.update('none');
                return chart;
            }
            return new window.Chart(canvas, config);
        }

        function desenharHistoricoTaxas(dados) {
            const canvas = $('rateHistoryChart');
            if (!canvas || !dados || !dados.rates) return;
            const registros = dados.rates;
            const seriesDatas = {
                selic: registros.selic.records.slice(-12),
                cdi: registros.cdi.records.slice(-12),
                ipca: registros.ipca.records.slice(-12)
            };
            const parseDataSerie = (data) => {
                const [dia, mes, ano] = data.split('/').map(Number);
                return new Date(ano, mes - 1, dia).getTime();
            };
            const labels = Array.from(new Set(Object.values(seriesDatas).flat().map((item) => item.data)))
                .sort((a, b) => parseDataSerie(a) - parseDataSerie(b));
            const series = [
                { label: 'Selic (% ao ano)', key: 'selic', color: chartPalette.pink, axis: 'y' },
                { label: 'CDI (variação mensal)', key: 'cdi', color: chartPalette.deepPink, axis: 'y1' },
                { label: 'IPCA (inflação mensal)', key: 'ipca', color: chartPalette.purple, axis: 'y1' }
            ];
            rateHistoryChart = desenharGrafico(rateHistoryChart, canvas, {
                type: 'line',
                data: {
                    labels,
                    datasets: series.map((serie) => ({
                        label: serie.label,
                        data: labels.map((label) => {
                            const registro = seriesDatas[serie.key].find((item) => item.data === label);
                            return registro ? registro.valor : null;
                        }),
                        borderColor: serie.color,
                        backgroundColor: serie.color,
                        borderWidth: 2,
                        pointRadius: 2,
                        pointBackgroundColor: serie.color,
                        pointBorderColor: chartPalette.white,
                        pointHoverRadius: 5,
                        pointHoverBackgroundColor: serie.color,
                        pointHoverBorderColor: chartPalette.white,
                        hoverBorderColor: serie.color,
                        tension: 0.25,
                        yAxisID: serie.axis,
                        spanGaps: false
                    }))
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { position: 'bottom', labels: { color: chartPalette.text } },
                        tooltip: {
                            backgroundColor: chartPalette.dark,
                            titleColor: chartPalette.white,
                            bodyColor: chartPalette.white,
                            borderColor: chartPalette.pink,
                            borderWidth: 1
                        }
                    },
                    scales: {
                        y: {
                            title: { display: true, text: 'Selic anual (%)', color: chartPalette.text },
                            position: 'left',
                            ticks: { color: chartPalette.text },
                            grid: { color: chartPalette.grid }
                        },
                        y1: {
                            title: { display: true, text: 'Variação mensal (%)', color: chartPalette.text },
                            position: 'right',
                            ticks: { color: chartPalette.text },
                            grid: { drawOnChartArea: false, color: chartPalette.grid }
                        },
                        x: { ticks: { maxTicksLimit: 6, color: chartPalette.text }, grid: { color: chartPalette.grid } }
                    }
                }
            });
        }

        function mostrarIndicadores(dados) {
            if (!dados || !dados.rates || !dados.currencies) return;
            $('market-selic').textContent = `${formatarPercentual(dados.rates.selic.annual)} a.a.`;
            $('market-cdi').textContent = `${formatarPercentual(dados.rates.cdi.annual)} a.a.`;
            $('market-ipca').textContent = `${formatarPercentual(dados.rates.ipca.annual)} em 12 meses`;
            $('market-usd').textContent = formatarMoeda(dados.currencies.values.USD.value);
            $('market-eur').textContent = formatarMoeda(dados.currencies.values.EUR.value);
            $('market-btc').textContent = formatarMoeda(dados.currencies.values.BTC.value);
            const fontes = [
                dados.rates.selic.source, dados.rates.cdi.source, dados.rates.ipca.source,
                dados.currencies.source
            ];
            const nota = $('market-source-note');
            if (nota) {
                nota.textContent = fontes.includes('demo')
                    ? 'Uma ou mais fontes estão indisponíveis; valores demonstrativos serão usados até a próxima atualização.'
                    : fontes.includes('cache')
                        ? 'Uma ou mais fontes estão indisponíveis; exibindo os últimos valores salvos neste navegador.'
                        : `Fontes públicas atualizadas em ${new Date(dados.updatedAt).toLocaleString('pt-BR')}.`;
            }
            const taxaEmprestimo = $('loanRate');
            const fonteTaxaEmprestimo = $('loanRateSource');
            if (taxaEmprestimo && !taxaEmprestimoEditada) {
                const referencia = Math.min(30, Math.max(0, Math.round((dados.rates.selic.annual + 8) * 4) / 4));
                taxaEmprestimo.value = String(referencia);
                if (fonteTaxaEmprestimo) {
                    fonteTaxaEmprestimo.textContent = `Referência ilustrativa: Selic atual + 8 p.p. de spread; a taxa real depende da análise de crédito.`;
                }
            }
            desenharHistoricoTaxas(dados);
            if (typeof atualizarRendimento === 'function') atualizarRendimento();
            if (typeof atualizarEmprestimo === 'function') atualizarEmprestimo();
        }

        async function atualizarIndicadores() {
            const botaoAtualizar = $('btnAtualizarMercado');
            if (botaoAtualizar) botaoAtualizar.disabled = true;
            try {
                marketData = await window.nexusLoadMarketData();
                mostrarIndicadores(marketData);
            } catch (erroMercado) {
                console.error('Não foi possível carregar os indicadores públicos.', erroMercado);
                const nota = $('market-source-note');
                if (nota) nota.textContent = 'Não foi possível carregar os indicadores. Tente novamente mais tarde.';
            } finally {
                if (botaoAtualizar) botaoAtualizar.disabled = false;
            }
        }

        if ($('btnAtualizarMercado')) {
            $('btnAtualizarMercado').addEventListener('click', atualizarIndicadores);
            atualizarIndicadores();
        }

        function filtrarAtivos() {
            const termo = norm(buscaInput.value.trim());
            const liq = liquidezSelect.value;

            return ativosBase.filter((a) =>
                (catAtual === 'todos' || a.cat === catAtual) &&
                (liq === 'todas' || a.liquidez === liq) &&
                (!termo || norm(a.nome).includes(termo) || norm(a.sub).includes(termo))
            );
        }

        function renderTabelaInvest() {
            const lista = filtrarAtivos();

            tbodyInvest.innerHTML = lista.map((a) => `
                <tr>
                    <td>
                        <div class="asset-cell">
                            <span class="asset-icon ${a.cor}">${iconesSvg[a.icone]}</span>
                            <div>
                                <strong>${a.nome}</strong>
                                <small>${a.sub}</small>
                            </div>
                        </div>
                    </td>
                    <td>${a.cat}</td>
                    <td class="mov-value">${moedaInteira(a.valor)}</td>
                    <td class="${a.rent >= 0 ? 'rent-positive' : 'rent-negative'}">${formatarRent(a.rent)}</td>
                    <td>${a.liquidez}</td>
                    <td><span class="inv-badge-carteira">Em carteira</span></td>
                </tr>
            `).join('');

            vazioBox.hidden = lista.length > 0;
            const ini = (pagAtual - 1) * POR_PAGINA_INV + 1;
            const fim = Math.min(pagAtual * POR_PAGINA_INV, TOTAL_ATIVOS);
            $('investIntervalo').textContent = lista.length === ativosBase.length
                ? `Exibindo ${ini}–${fim} de ${TOTAL_ATIVOS} ativos`
                : `Exibindo ${lista.length} ativo(s) filtrado(s)`;
        }

        function renderPaginacaoInvest() {
            const itens = [1, 2];
            paginasBox.innerHTML = itens.map((p) => `
                <button type="button" class="mov-page ${p === pagAtual ? 'active' : ''}" data-inv-pag="${p}">${p}</button>
            `).join('');
            btnAnt.disabled = pagAtual === 1;
            btnProx.disabled = pagAtual === PAGINAS_INV;
        }

        catTabs.forEach((t) => {
            t.addEventListener('click', () => {
                catTabs.forEach((b) => b.classList.remove('active'));
                t.classList.add('active');
                catAtual = t.dataset.cat;
                renderTabelaInvest();
            });
        });

        buscaInput.addEventListener('input', renderTabelaInvest);
        liquidezSelect.addEventListener('change', renderTabelaInvest);

        paginasBox.addEventListener('click', (e) => {
            const b = e.target.closest('[data-inv-pag]');
            if (!b) return;
            pagAtual = Number(b.dataset.invPag);
            renderTabelaInvest();
            renderPaginacaoInvest();
        });

        btnAnt.addEventListener('click', () => {
            if (pagAtual > 1) {
                pagAtual--;
                renderTabelaInvest();
                renderPaginacaoInvest();
            }
        });

        btnProx.addEventListener('click', () => {
            if (pagAtual < PAGINAS_INV) {
                pagAtual++;
                renderTabelaInvest();
                renderPaginacaoInvest();
            }
        });

        renderTabelaInvest();
        renderPaginacaoInvest();

        // --- CALCULADORA 1: RENDIMENTO E PRAZO ---
        const parseMoedaBR = (str) => {
            const limpo = String(str || '').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
            const n = parseFloat(limpo);
            return Number.isFinite(n) ? n : 0;
        };

        const formatarBRL = (val) => val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        let unidadePrazo = 'meses';
        const inputCap = $('calcCapital');
        const inputAporte = $('calcAporte');
        const inputTaxa = $('calcTaxa');
        const inputPrazo = $('calcPrazo');
        const inputTipoTaxa = $('calcTipoTaxa');

        function taxaAnualSimulacao() {
            const taxas = marketData && marketData.rates ? marketData.rates : null;
            const percentual = Math.max(0, parseMoedaBR(inputTaxa.value));
            if (inputTipoTaxa.value === 'cdi') return (taxas ? taxas.cdi.annual : 12) * percentual / 100;
            if (inputTipoTaxa.value === 'selic') return (taxas ? taxas.selic.annual : 12) * percentual / 100;
            if (inputTipoTaxa.value === 'ipca') {
                const ipca = taxas ? taxas.ipca.annual : 4.5;
                return ((1 + ipca / 100) * (1 + percentual / 100) - 1) * 100;
            }
            return percentual;
        }

        function atualizarRendimento() {
            const capital = Math.max(0, parseMoedaBR(inputCap.value));
            const aporte = Math.max(0, parseMoedaBR(inputAporte.value));
            const quantidade = Math.max(1, Math.min(600, parseInt(inputPrazo.value, 10) || 1));
            const meses = unidadePrazo === 'anos' ? quantidade * 12 : quantidade;
            const taxaAnual = taxaAnualSimulacao();
            const taxaMensal = Math.pow(1 + taxaAnual / 100, 1 / 12) - 1;
            let montante = capital;
            let totalInvestido = capital;
            const labels = ['Hoje'];
            const aplicados = [capital];
            const patrimonio = [capital];

            for (let mes = 1; mes <= meses; mes++) {
                montante = montante * (1 + taxaMensal) + aporte;
                totalInvestido += aporte;
                labels.push(`${mes}m`);
                aplicados.push(totalInvestido);
                patrimonio.push(montante);
            }

            const juros = Math.max(0, montante - totalInvestido);
            const nomesTaxas = { cdi: 'CDI', ipca: 'IPCA + adicional', selic: 'Selic', fixa: 'taxa fixa' };
            $('resAcumulado').textContent = formatarBRL(montante);
            $('resResumo').textContent = `${meses} meses · ${nomesTaxas[inputTipoTaxa.value]} estimado em ${formatarPercentual(taxaAnual)} ao ano · ${formatarBRL(juros)} em rendimentos`;
            ultimaSimulacao = {
                type: nomesTaxas[inputTipoTaxa.value],
                capital,
                monthlyContribution: aporte,
                months: meses,
                annualRate: taxaAnual,
                invested: totalInvestido,
                total: montante,
                interest: juros,
                labels,
                investedSeries: aplicados,
                totalSeries: patrimonio
            };

            projectionChart = desenharGrafico(projectionChart, $('investmentProjectionChart'), {
                type: 'line',
                data: {
                    labels,
                    datasets: [
                        { label: 'Total aplicado', data: aplicados, borderColor: chartPalette.lilac, backgroundColor: 'rgba(200, 186, 214, 0.12)', borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: chartPalette.lilac, pointHoverBorderColor: chartPalette.white, hoverBorderColor: chartPalette.pink, tension: 0.2 },
                        { label: 'Patrimônio estimado', data: patrimonio, borderColor: chartPalette.pink, backgroundColor: 'rgba(247, 94, 247, 0.14)', borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: chartPalette.pink, pointHoverBorderColor: chartPalette.white, hoverBorderColor: chartPalette.deepPink, fill: true, tension: 0.25 }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { position: 'bottom', labels: { color: chartPalette.text } },
                        tooltip: {
                            backgroundColor: chartPalette.dark,
                            titleColor: chartPalette.white,
                            bodyColor: chartPalette.white,
                            borderColor: chartPalette.pink,
                            borderWidth: 1,
                            callbacks: { label: (contexto) => `${contexto.dataset.label}: ${formatarBRL(contexto.parsed.y)}` }
                        }
                    },
                    scales: {
                        y: { ticks: { callback: (valor) => formatarBRL(valor), color: chartPalette.text }, grid: { color: chartPalette.grid } },
                        x: { ticks: { maxTicksLimit: 6, color: chartPalette.text }, grid: { color: chartPalette.grid } }
                    }
                }
            });
        }

        function atualizarRotuloTaxa() {
            const labels = {
                cdi: ['Percentual do CDI', 'Percentual do CDI usado na estimativa.', 'Use 100% para acompanhar o CDI.'],
                ipca: ['Adicional ao IPCA (% a.a.)', 'Adicione uma taxa anual à inflação acumulada.', 'Exemplo: 5 significa IPCA + 5% ao ano.'],
                selic: ['Percentual da Selic', 'Percentual da taxa básica usado na estimativa.', 'Use 100% para acompanhar a Selic.'],
                fixa: ['Taxa fixa anual (%)', 'Informe uma taxa anual como exemplo.', 'Exemplo: 10 significa 10% ao ano.']
            }[inputTipoTaxa.value];
            $('calcTaxaLabel').textContent = labels[0];
            $('calcTipoAjuda').textContent = labels[1];
            $('calcTaxaHint').textContent = labels[2];
            inputTaxa.value = inputTipoTaxa.value === 'ipca' ? '5,00' : inputTipoTaxa.value === 'fixa' ? '10,00' : '100,00';
            atualizarRendimento();
        }

        document.querySelectorAll('#prazoUnidadeToggle button').forEach((btnUnit) => {
            btnUnit.addEventListener('click', () => {
                document.querySelectorAll('#prazoUnidadeToggle button').forEach((button) => button.classList.remove('active'));
                btnUnit.classList.add('active');
                unidadePrazo = btnUnit.dataset.unit;
                $('prazoSufixo').textContent = unidadePrazo;
                atualizarRendimento();
            });
        });
        inputTipoTaxa.addEventListener('change', atualizarRotuloTaxa);
        [inputCap, inputAporte, inputTaxa, inputPrazo].forEach((input) => input.addEventListener('input', atualizarRendimento));
        $('btnSalvarSimulacao').addEventListener('click', () => {
            if (!store || !ultimaSimulacao) return;
            const agora = new Date();
            store.dispatch({
                type: 'SAVE_SIMULATION',
                simulation: Object.assign({}, ultimaSimulacao, {
                    id: `${agora.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
                    createdAt: agora.toISOString()
                })
            });
            renderSimulacoesSalvas();
        });

        function renderSimulacoesSalvas() {
            const lista = $('listaSimulacoes');
            const vazio = $('simulacoesVazias');
            if (!lista || !store) return;
            const simulacoes = store.getState().simulations || [];
            lista.replaceChildren();
            vazio.hidden = simulacoes.length > 0;
            simulacoes.forEach((simulacao) => {
                const item = document.createElement('li');
                const resumo = document.createElement('div');
                const titulo = document.createElement('strong');
                const detalhe = document.createElement('small');
                const excluir = document.createElement('button');
                titulo.textContent = `${simulacao.type} · ${simulacao.months} meses`;
                detalhe.textContent = `Aplicado ${formatarBRL(simulacao.invested)} · estimativa ${formatarBRL(simulacao.total)}`;
                excluir.type = 'button';
                excluir.className = 'date-filter';
                excluir.textContent = 'Excluir';
                excluir.setAttribute('aria-label', `Excluir simulação ${titulo.textContent}`);
                excluir.addEventListener('click', () => {
                    store.dispatch({ type: 'DELETE_SIMULATION', id: simulacao.id });
                    renderSimulacoesSalvas();
                });
                resumo.append(titulo, detalhe);
                item.append(resumo, excluir);
                lista.appendChild(item);
            });
        }

        renderSimulacoesSalvas();
        atualizarRendimento();

        const tutorial = $('simulatorTutorial');
        const botaoFecharTutorial = $('btnFecharTutorial');
        if (tutorial && store.getState().preferences.tutorialDismissed) tutorial.hidden = true;
        if (botaoFecharTutorial) {
            botaoFecharTutorial.addEventListener('click', () => {
                tutorial.hidden = true;
                store.dispatch({ type: 'SET_PREFERENCE', name: 'tutorialDismissed', value: true });
            });
        }

        const inputEmprestimo = $('loanAmount');
        const inputJurosEmprestimo = $('loanRate');
        const inputMesesEmprestimo = $('loanMonths');
        const seletorMetodoEmprestimo = $('loanMethod');
        let taxaEmprestimoEditada = false;

        function atualizarEmprestimo() {
            const principal = Number(inputEmprestimo.value);
            const taxaAnual = Number(inputJurosEmprestimo.value) / 100;
            const parcelas = Number(inputMesesEmprestimo.value);
            const taxaMensal = Math.pow(1 + taxaAnual, 1 / 12) - 1;
            const metodo = seletorMetodoEmprestimo.value;
            const amortizacaoSAC = principal / parcelas;
            const parcelaPRICE = taxaMensal === 0
                ? principal / parcelas
                : principal * taxaMensal / (1 - Math.pow(1 + taxaMensal, -parcelas));
            let saldo = principal;
            let totalJuros = 0;
            const cronograma = [];
            for (let mes = 1; mes <= parcelas; mes++) {
                const juros = saldo * taxaMensal;
                const amortizacao = metodo === 'SAC' ? amortizacaoSAC : parcelaPRICE - juros;
                const parcela = amortizacao + juros;
                saldo = Math.max(0, saldo - amortizacao);
                totalJuros += juros;
                cronograma.push({ mes, parcela, juros, amortizacao, saldo });
            }
            const primeira = cronograma[0];
            const ultima = cronograma[cronograma.length - 1];
            $('loanAmountLabel').textContent = formatarBRL(principal);
            $('loanRateLabel').textContent = `${Number(inputJurosEmprestimo.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%`;
            $('loanMonthsLabel').textContent = `${parcelas} meses`;
            $('loanFirstPayment').textContent = formatarBRL(primeira.parcela);
            $('loanLastPayment').textContent = formatarBRL(ultima.parcela);
            $('loanTotalInterest').textContent = formatarBRL(totalJuros);
            $('loanTotalPaid').textContent = formatarBRL(principal + totalJuros);
            $('loanSchedule').innerHTML = cronograma.slice(0, 12).map((linha) => `
                <tr><td>${linha.mes}</td><td>${formatarBRL(linha.parcela)}</td><td>${formatarBRL(linha.juros)}</td><td>${formatarBRL(linha.amortizacao)}</td><td>${formatarBRL(linha.saldo)}</td></tr>
            `).join('');
            loanChart = desenharGrafico(loanChart, $('loanAmortizationChart'), {
                type: 'line',
                data: {
                    labels: cronograma.map((linha) => linha.mes),
                    datasets: [
                        { label: 'Saldo devedor', data: cronograma.map((linha) => linha.saldo), borderColor: chartPalette.pink, backgroundColor: 'rgba(247, 94, 247, 0.12)', borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: chartPalette.pink, pointHoverBorderColor: chartPalette.white, hoverBorderColor: chartPalette.deepPink, fill: true, yAxisID: 'y' },
                        { label: 'Valor da parcela', data: cronograma.map((linha) => linha.parcela), borderColor: chartPalette.lilac, backgroundColor: chartPalette.lilac, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: chartPalette.lilac, pointHoverBorderColor: chartPalette.white, hoverBorderColor: chartPalette.pink, yAxisID: 'y1' }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { position: 'bottom', labels: { color: chartPalette.text } },
                        tooltip: {
                            backgroundColor: chartPalette.dark,
                            titleColor: chartPalette.white,
                            bodyColor: chartPalette.white,
                            borderColor: chartPalette.pink,
                            borderWidth: 1
                        }
                    },
                    scales: {
                        y: { type: 'linear', position: 'left', title: { display: true, text: 'Saldo (R$)', color: chartPalette.text }, ticks: { color: chartPalette.text }, grid: { color: chartPalette.grid } },
                        y1: { type: 'linear', position: 'right', title: { display: true, text: 'Parcela (R$)', color: chartPalette.text }, ticks: { color: chartPalette.text }, grid: { drawOnChartArea: false, color: chartPalette.grid } },
                        x: { title: { display: true, text: 'Mês', color: chartPalette.text }, ticks: { maxTicksLimit: 8, color: chartPalette.text }, grid: { color: chartPalette.grid } }
                    }
                }
            });
        }

        inputJurosEmprestimo.addEventListener('input', () => {
            taxaEmprestimoEditada = true;
            const fonte = $('loanRateSource');
            if (fonte) fonte.textContent = 'Taxa ajustada manualmente para esta estimativa.';
            atualizarEmprestimo();
        });
        [inputEmprestimo, inputMesesEmprestimo].forEach((input) => input.addEventListener('input', atualizarEmprestimo));
        seletorMetodoEmprestimo.addEventListener('change', atualizarEmprestimo);
        atualizarEmprestimo();

        // --- CALCULADORA 2: ROLAGEM DE POSICIONAMENTO ---
        function atualizarRolagem() {
            const pAtual = parseMoedaBR($('rolPrecoAtual').value);
            const pAlvo = parseMoedaBR($('rolPrecoAlvo').value);
            const aporte = Math.max(0, parseMoedaBR($('rolAporte').value));
            const unidades = 1000;

            const retornoPct = pAtual > 0 ? ((pAlvo - pAtual) / pAtual) * 100 : 0;
            const novoMedio = pAtual + (aporte / unidades);

            const sinal = retornoPct >= 0 ? '+' : '−';
            const elRet = $('rolRetorno');
            elRet.textContent = `${sinal}${Math.abs(retornoPct).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
            elRet.className = retornoPct >= 0 ? 'rent-positive' : 'rent-negative';
            $('rolPrecoMedio').textContent = formatarBRL(novoMedio);
        }

        ['rolPrecoAtual', 'rolPrecoAlvo', 'rolAporte'].forEach((id) => {
            $(id).addEventListener('input', atualizarRolagem);
        });
        $('btnCalcularRolagem').addEventListener('click', atualizarRolagem);
        atualizarRolagem();
    }
});

/* === LÓGICA DA PÁGINA DE RELATÓRIOS === */
document.addEventListener('DOMContentLoaded', () => {
    const relRoot = document.getElementById('relatorios-root');
    if (!relRoot) return;

    const TIPOS = ['Consolidado de investimentos', 'Desempenho da carteira', 'Movimentações do período', 'Composição por classe'];
    const CLIENTES = ['Todos os clientes', 'Ana Luiza Martins', 'Bernardo Oliveira', 'Camila Freire', 'Diego Nascimento', 'Elisa Montenegro', 'Felipe Santoro'];
    const CARTEIRAS = ['Carteira consolidada', 'Renda fixa', 'Fundos', 'Ações'];
    const ROTULOS = { concluido: 'Concluído', processando: 'Em processamento' };
    const BADGE = { concluido: 'ativo', processando: 'analise' };

    let relatorios = [
        { id: 7, tipo: TIPOS[0], sub: 'Todos os clientes · Carteira consolidada', data: '28/09/2026 18:02', status: 'concluido', fmt: 'PDF' },
        { id: 6, tipo: TIPOS[1], sub: 'Ana Luiza Martins · Renda fixa', data: '26/09/2026 17:15', status: 'concluido', fmt: 'PDF' },
        { id: 5, tipo: TIPOS[2], sub: 'Todos os clientes · Carteira consolidada', data: '26/09/2026 15:10', status: 'concluido', fmt: 'XLSX' },
        { id: 4, tipo: TIPOS[3], sub: 'Bernardo Oliveira · Fundos', data: '25/09/2026 10:08', status: 'concluido', fmt: 'PDF' },
        { id: 3, tipo: TIPOS[1], sub: 'Camila Freire · Carteira consolidada', data: '24/09/2026 14:20', status: 'concluido', fmt: 'PDF' },
        { id: 2, tipo: TIPOS[0], sub: 'Todos os clientes · Carteira consolidada', data: '15/09/2026 09:10', status: 'concluido', fmt: 'PDF' },
        { id: 1, tipo: TIPOS[2], sub: 'Diego Nascimento · Ações', data: '10/09/2026 11:45', status: 'concluido', fmt: 'XLSX' }
    ];

    let tela = location.hash === '#gerar' ? 'gerar' : 'lista';
    let filtroBusca = '';
    let filtroStatus = 'todos';
    let filtroTipo = 'todos';
    let toastTimer = null;

    const pad = (n) => String(n).padStart(2, '0');
    const dataBR = (iso) => iso.split('-').reverse().join('/');
    const agora = () => {
        const d = new Date();
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');

    const toastEl = document.createElement('div');
    toastEl.className = 'rel-toast';
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);

    function obterIdentidadeConta() {
        const estado = window.nexusStore ? window.nexusStore.getState() : {};
        return {
            gerente: estado.manager ? estado.manager.name : 'Gerente',
            instituicao: estado.institution ? estado.institution.name : 'Instituição'
        };
    }

    function escaparHTML(valor) {
        return String(valor).replace(/[&<>"']/g, (caractere) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[caractere]));
    }

    function avisar(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
    }

    function baixar(r) {
        const identidade = obterIdentidadeConta();
        const linhas = [
            ['Relatório', r.tipo],
            ['Abrangência', r.sub],
            ['Instituição', identidade.instituicao],
            ['Gerado em', r.data],
            ['Solicitante', identidade.gerente]
        ];
        if (r.fmt === 'XLSX') {
            const csvCelula = (valor) => {
                const texto = String(valor == null ? '' : valor);
                return /[;"\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
            };
            const csv = '\uFEFF' + linhas.map((linha) => linha.map(csvCelula).join(';')).join('\n');
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            a.download = slug(r.tipo) + '.csv';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            return;
        }
        const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${escaparHTML(r.tipo)}</title>
            <style>body{font-family:Inter,Arial,sans-serif;padding:40px;color:#1B0B2E}h1{margin:0 0 4px}td{padding:8px 16px 8px 0}</style></head>
            <body><h1>${escaparHTML(r.tipo)}</h1><p>NEXUS · ${escaparHTML(identidade.instituicao)}</p><table>
            ${linhas.map((l) => `<tr><td><strong>${escaparHTML(l[0])}</strong></td><td>${escaparHTML(l[1])}</td></tr>`).join('')}
            </table><script>window.onload=()=>window.print()<\/script></body></html>`;
        const w = window.open('', '_blank');
        if (w) { w.document.write(html); w.document.close(); }
        else avisar('Libere os pop-ups para abrir o PDF.');
    }

    function atualizarBreadcrumb() {
        const crumb = document.getElementById('breadcrumb-title');
        if (crumb) crumb.textContent = tela === 'gerar' ? 'Gerar relatório' : 'Relatórios';
        window.scrollTo({ top: 0 });
    }

    function atualizarTabela() {
        const tbody = document.getElementById('rel-tbody');
        const vazio = document.getElementById('rel-empty');
        if (!tbody) return;

        const filtrados = relatorios.filter((r) =>
            (filtroStatus === 'todos' || r.status === filtroStatus) &&
            (filtroTipo === 'todos' || r.tipo === filtroTipo) &&
            (r.tipo + ' ' + r.sub).toLowerCase().includes(filtroBusca.trim().toLowerCase())
        );

        tbody.innerHTML = filtrados.map((r) => `
            <tr>
                <td><strong>${r.tipo}</strong><br /><small class="sub-text-dark">${r.sub}</small></td>
                <td>${r.tipo}</td>
                <td>${r.data}</td>
                <td><span class="status-badge ${BADGE[r.status]}">${ROTULOS[r.status]}</span></td>
                <td>${r.fmt}</td>
                <td>
                    <button type="button" class="icon-act" data-baixar="${r.id}" ${r.status === 'processando' ? 'disabled' : ''}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>
                        <span>Baixar</span>
                    </button>
                </td>
            </tr>
        `).join('');

        vazio.style.display = filtrados.length === 0 ? 'block' : 'none';

        tbody.querySelectorAll('[data-baixar]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const item = relatorios.find((x) => x.id === Number(btn.dataset.baixar));
                if (item) baixar(item);
            });
        });
    }

    function renderLista() {
        const prontos = relatorios.filter((r) => r.status === 'concluido').length;
        const proc = relatorios.length - prontos;
        const abas = [['todos', 'Todos'], ['concluido', 'Concluídos'], ['processando', 'Processando']];

        relRoot.innerHTML = `
            <section class="app-screen active">
                <div class="content-wrapper">
                    <div class="page-title-row">
                        <div>
                            <h1>Relatórios</h1>
                            <p class="section-desc">Gere, consulte e compartilhe os resultados dos investimentos.</p>
                        </div>
                        <button class="btn-pink-solid" id="btnNovoRelatorio">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
                            <span>Novo relatório</span>
                        </button>
                    </div>

                    <div class="metrics-cards-grid cols-3">
                        <div class="metric-card-dark">
                            <div class="metric-card-header">
                                <span class="card-label-light">Histórico no período</span>
                                <span class="card-icon-bg pink" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h8"/></svg>
                                </span>
                            </div>
                            <div class="metric-value-white">${pad(relatorios.length)}</div>
                        </div>
                        <div class="metric-card-light">
                            <div class="metric-card-header">
                                <span class="card-label-dark">Prontos p/ download</span>
                                <span class="card-icon-bg cream" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>
                                </span>
                            </div>
                            <div class="metric-value-dark">${pad(prontos)}</div>
                        </div>
                        <div class="metric-card-light">
                            <div class="metric-card-header">
                                <span class="card-label-dark">Em processamento</span>
                                <span class="card-icon-bg cream" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
                                </span>
                            </div>
                            <div class="metric-value-dark">${pad(proc)}</div>
                        </div>
                    </div>

                    <div class="toolbar-row">
                        <label class="search-box">
                            <svg class="search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
                            <input type="text" id="relBusca" placeholder="Buscar relatório ou cliente" aria-label="Buscar relatório ou cliente" autocomplete="off" value="${filtroBusca}" />
                        </label>
                        <div class="tabs-pill" id="relTabs">
                            ${abas.map(([v, nome]) => `<button class="tab ${filtroStatus === v ? 'active' : ''}" data-status="${v}">${nome}</button>`).join('')}
                        </div>
                        <div class="select-wrapper">
                            <select id="relFiltroTipo" aria-label="Filtrar por tipo">
                                <option value="todos">Todos os tipos</option>
                                ${TIPOS.map((t) => `<option value="${t}" ${filtroTipo === t ? 'selected' : ''}>${t}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="positions-table-box v2">
                        <div class="table-header-row">
                            <div>
                                <h3>Histórico de relatórios</h3>
                                <span class="sub-text-dark">Relatórios gerados na sua conta, do mais recente ao mais antigo.</span>
                            </div>
                        </div>
                        <div class="table-responsive">
                            <table class="positions-table">
                                <thead>
                                    <tr><th>RELATÓRIO</th><th>TIPO</th><th>GERADO EM</th><th>STATUS</th><th>FORMATO</th><th>AÇÕES</th></tr>
                                </thead>
                                <tbody id="rel-tbody"></tbody>
                            </table>
                            <p class="empty-state" id="rel-empty" style="display:none">Nenhum relatório encontrado com esses filtros.</p>
                        </div>
                    </div>
                </div>
            </section>
        `;

        document.getElementById('btnNovoRelatorio').addEventListener('click', () => {
            tela = 'gerar';
            render();
        });

        document.getElementById('relBusca').addEventListener('input', (e) => {
            filtroBusca = e.target.value;
            atualizarTabela();
        });

        document.querySelectorAll('#relTabs .tab').forEach((tab) => {
            tab.addEventListener('click', () => {
                filtroStatus = tab.dataset.status;
                document.querySelectorAll('#relTabs .tab').forEach((t) => t.classList.remove('active'));
                tab.classList.add('active');
                atualizarTabela();
            });
        });

        document.getElementById('relFiltroTipo').addEventListener('change', (e) => {
            filtroTipo = e.target.value;
            atualizarTabela();
        });

        atualizarTabela();
    }

    function renderGerar() {
        const form = {
            tipo: TIPOS[0], cliente: CLIENTES[0], carteira: CARTEIRAS[0],
            inicio: '2026-09-01', fim: '2026-09-30', fmt: 'PDF', detalhe: true
        };
        const identidade = obterIdentidadeConta();

        relRoot.innerHTML = `
            <section class="app-screen active">
                <div class="content-wrapper">
                    <div class="page-title-row">
                        <div>
                            <h1>Gerar relatório</h1>
                            <p class="section-desc">Personalize os dados e prepare um novo relatório de investimentos.</p>
                        </div>
                        <button class="date-filter" id="btnVoltarRel">Voltar para relatórios</button>
                    </div>

                    <div class="rel-grid">
                        <div>
                            <div class="rel-card">
                                <h3 class="rel-card-heading">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v2m0 14v2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42M3 12h2m14 0h2M5.64 18.36l1.42-1.42m9.88-9.88 1.42-1.42"/><circle cx="12" cy="12" r="4"/></svg>
                                    Configuração do relatório
                                </h3>
                                <span class="sub-text-dark">Defina o conteúdo e a abrangência do documento.</span>
                                <div class="rel-fields">
                                    <div class="full">
                                        <label for="relTipo">Tipo de relatório *</label>
                                        <select id="relTipo">${TIPOS.map((t) => `<option>${t}</option>`).join('')}</select>
                                    </div>
                                    <div>
                                        <label for="relCliente">Cliente *</label>
                                        <select id="relCliente">${CLIENTES.map((c) => `<option>${c}</option>`).join('')}</select>
                                    </div>
                                    <div>
                                        <label for="relCarteira">Carteira *</label>
                                        <select id="relCarteira">${CARTEIRAS.map((c) => `<option>${c}</option>`).join('')}</select>
                                    </div>
                                </div>
                            </div>

                            <div class="rel-card">
                                <h3 class="rel-card-heading">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
                                    Período e formato
                                </h3>
                                <span class="sub-text-dark">Escolha o intervalo de análise e o formato do arquivo.</span>
                                <div class="rel-fields">
                                    <div>
                                        <label for="relInicio">Data inicial *</label>
                                        <input type="date" id="relInicio" value="${form.inicio}" />
                                    </div>
                                    <div>
                                        <label for="relFim">Data final *</label>
                                        <input type="date" id="relFim" value="${form.fim}" />
                                    </div>
                                    <div class="full fmt-opts">
                                        <label class="fmt-opt">
                                            <input type="radio" name="relFmt" value="PDF" checked />
                                            <span><strong>PDF</strong><br /><small>Pronto para apresentação</small></span>
                                        </label>
                                        <label class="fmt-opt">
                                            <input type="radio" name="relFmt" value="XLSX" />
                                            <span><strong>XLSX</strong><br /><small>Dados para planilha</small></span>
                                        </label>
                                    </div>
                                    <label class="full">
                                        <input type="checkbox" id="relDetalhe" checked /> Incluir detalhamento de ativos e notas metodológicas
                                    </label>
                                </div>
                                <div class="rel-erro" id="relErro" role="alert"></div>
                            </div>
                        </div>

                        <aside>
                            <div class="rel-resumo">
                                <h3 class="rel-resumo-heading">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>
                                    Resumo do relatório
                                </h3>
                                <dl>
                                    <dt>Relatório</dt><dd id="resTipo">${form.tipo}</dd>
                                    <dt>Abrangência</dt><dd id="resAbrangencia">${form.cliente} · ${form.carteira}</dd>
                                    <dt>Instituição</dt><dd>${escaparHTML(identidade.instituicao)}</dd>
                                    <dt>Período</dt><dd id="resPeriodo">${dataBR(form.inicio)} a ${dataBR(form.fim)}</dd>
                                    <dt>Formato</dt><dd id="resFormato">PDF · Com detalhamento</dd>
                                    <dt>Solicitante</dt><dd>${escaparHTML(identidade.gerente)}</dd>
                                </dl>
                            </div>
                            <div class="rel-actions">
                                <button class="date-filter" id="btnCancelarRel">Cancelar</button>
                                <button class="btn-pink-solid" id="btnConfirmarRel">Confirmar e gerar</button>
                            </div>
                        </aside>
                    </div>
                </div>
            </section>
        `;

        function atualizarResumo() {
            form.tipo = document.getElementById('relTipo').value;
            form.cliente = document.getElementById('relCliente').value;
            form.carteira = document.getElementById('relCarteira').value;
            form.inicio = document.getElementById('relInicio').value;
            form.fim = document.getElementById('relFim').value;
            form.fmt = document.querySelector('input[name="relFmt"]:checked').value;
            form.detalhe = document.getElementById('relDetalhe').checked;

            document.getElementById('resTipo').textContent = form.tipo;
            document.getElementById('resAbrangencia').textContent = `${form.cliente} · ${form.carteira}`;
            document.getElementById('resPeriodo').textContent = form.inicio && form.fim ? `${dataBR(form.inicio)} a ${dataBR(form.fim)}` : '—';
            document.getElementById('resFormato').textContent = `${form.fmt}${form.detalhe ? ' · Com detalhamento' : ''}`;
        }

        ['relTipo', 'relCliente', 'relCarteira', 'relInicio', 'relFim', 'relDetalhe'].forEach((id) => {
            document.getElementById(id).addEventListener('change', atualizarResumo);
        });
        document.querySelectorAll('input[name="relFmt"]').forEach((r) => r.addEventListener('change', atualizarResumo));

        const voltar = () => { tela = 'lista'; render(); };
        document.getElementById('btnVoltarRel').addEventListener('click', voltar);
        document.getElementById('btnCancelarRel').addEventListener('click', voltar);

        document.getElementById('btnConfirmarRel').addEventListener('click', () => {
            const erroEl = document.getElementById('relErro');
            if (!form.inicio || !form.fim) {
                erroEl.textContent = 'Preencha a data inicial e a data final.';
                return;
            }
            if (form.inicio > form.fim) {
                erroEl.textContent = 'A data inicial não pode ser depois da data final.';
                return;
            }
            erroEl.textContent = '';

            const novo = {
                id: Math.max(...relatorios.map((r) => r.id)) + 1,
                tipo: form.tipo,
                sub: `${form.cliente} · ${form.carteira}`,
                data: agora(),
                status: 'processando',
                fmt: form.fmt
            };
            relatorios = [novo, ...relatorios];
            tela = 'lista';
            render();
            avisar('Gerando relatório...');

            setTimeout(() => {
                relatorios = relatorios.map((r) => r.id === novo.id ? { ...r, status: 'concluido' } : r);
                if (tela === 'lista') renderLista();
                avisar('Relatório pronto! Clique em Baixar.');
            }, 1800);
        });
    }

    function render() {
        atualizarBreadcrumb();
        if (tela === 'gerar') renderGerar();
        else renderLista();
    }

    const sair = document.getElementById('btnLogout');
    if (sair) sair.addEventListener('click', () => { window.location.href = 'index.html'; });

    render();
});


