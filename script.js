document.addEventListener('DOMContentLoaded', () => {
    // --- ELEMENTOS DA UI ---
    const welcomeView = document.getElementById('welcome-view');
    const dashboardView = document.getElementById('dashboard-view');
    const clientList = document.getElementById('client-list');
    const formImportGlpi = document.getElementById('form-import-glpi');
    const showAddClientModalBtn = document.getElementById('show-add-client-modal');
    const monthFilter = document.getElementById('month-filter');
    const idSearch = document.getElementById('id-search');
    const statementContainer = document.getElementById('statement-container');
    const modalBackdrop = document.getElementById('modal-backdrop');
    const modalTitle = document.getElementById('modal-title');
    const modalForm = document.getElementById('modal-form');
    const modalClose = document.getElementById('modal-close');

    // --- ESTADO GLOBAL ---
    let currentClient = null;
    let allClients = [];
    let fullHistory = [];

    // --- AUX ---
    const showToast = (message, type = 'success') => {
        const toastContainer = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.innerText = message;
        toastContainer.appendChild(toast);
        setTimeout(() => toast.classList.add('show'), 100);
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toastContainer.removeChild(toast), 500);
        }, 5000);
    };

    const formatNumber = (num) => {
        if (num === undefined || num === null) return '0.00';
        const n = Number(num || 0);
        if (isNaN(n)) return '0.00';
        return n.toFixed(2);
    };

    // converte decimal (ex: 1.5) para "1h30m" para exibição
    const decimalToDisplayHhMm = (dec) => {
        const n = Number(dec || 0);
        if (isNaN(n)) return '0h00m';
        const sign = n < 0 ? '-' : '';
        const abs = Math.abs(n);
        const hours = Math.floor(abs);
        const minutes = Math.round((abs - hours) * 60);
        return `${sign}${hours}h${String(minutes).padStart(2, '0')}m`;
    };

    // converte decimal para formato input "H:MM"
    const decimalToInputHhMm = (dec) => {
        const n = Number(dec || 0);
        if (isNaN(n)) return '0:00';
        const hours = Math.floor(n);
        const minutes = Math.round((n - hours) * 60);
        return `${hours}:${String(minutes).padStart(2, '0')}`;
    };

    // parse de entrada do usuário: "40", "40.5", "40,5", "40:30"
    const parseHourInputToDecimal = (str) => {
        if (str === null || str === undefined) return 0;
        let s = String(str).trim();
        if (s === '') return 0;
        s = s.replace(',', '.');
        if (s.includes(':')) {
            const parts = s.split(':').map(p => p.trim());
            const h = Number(parts[0]) || 0;
            const m = Number(parts[1]) || 0;
            return h + (m / 60);
        } else {
            const v = Number(s);
            return isNaN(v) ? 0 : v;
        }
    };

    const getSaldoClass = (val) => val < 0 ? 'negative' : 'positive';

    // Modal
    const showModal = () => modalBackdrop.style.display = 'flex';
    const hideModal = () => modalBackdrop.style.display = 'none';
    modalClose.addEventListener('click', hideModal);
    modalBackdrop.addEventListener('click', (e) => { if (e.target === modalBackdrop) hideModal(); });

    // RENDER CARDS
    const renderDashboardCards = (stats) => {
        const hc = currentClient && currentClient.horas_contratadas ? Number(currentClient.horas_contratadas) : 0;
        document.getElementById('card-horas-contratadas').innerText = decimalToDisplayHhMm(hc);
        document.getElementById('card-horas-mes').innerText = decimalToDisplayHhMm(stats.horas_mes_atual || 0);
        const saldoGeralEl = document.getElementById('card-saldo-geral');
        saldoGeralEl.innerText = decimalToDisplayHhMm(stats.saldo_acumulado_geral || 0);
        saldoGeralEl.className = `card-value ${getSaldoClass(stats.saldo_acumulado_geral)}`;
        document.getElementById('card-custo-mes').innerText = `R$ ${formatNumber(stats.custo_estimado_mes)}`;
    };

    const clearDashboardCards = () => {
        document.getElementById('card-horas-contratadas').innerText = '--';
        document.getElementById('card-horas-mes').innerText = '--';
        document.getElementById('card-saldo-geral').innerText = '--';
        document.getElementById('card-saldo-geral').className = 'card-value';
        document.getElementById('card-custo-mes').innerText = '--';
    };

    // LOAD GLOBAL STATS
    const loadGlobalStats = async () => {
        try {
            const res = await axios.get('/global_stats');
            const stats = res.data;
            document.getElementById('global-card-clientes').innerText = stats.total_clientes;
            document.getElementById('global-card-horas').innerText = formatNumber(stats.total_horas_lancadas);
            document.getElementById('global-card-custo').innerText = `R$ ${formatNumber(stats.custo_total_faturado)}`;
        } catch (error) {
            console.error("Erro ao carregar stats globais:", error);
        }
    };

    // VIEWS
    const showWelcomeView = () => {
        currentClient = null;
        dashboardView.style.display = 'none';
        welcomeView.style.display = 'block';
        document.querySelectorAll('#client-list li').forEach(li => li.classList.remove('active'));
        loadGlobalStats();
        ['calc_horas_contratadas','calc_valor_hora','calc_valor_hora_extra','calc_horas_trabalhadas'].forEach(id=>{
            const el = document.getElementById(id);
            if(el) el.value = '';
        });
        statementContainer.innerHTML = ''; // limpa extrato quando voltar ao welcome
    };

    // NOTE: showDashboardView agora recarrega o histórico do cliente automaticamente
    const showDashboardView = async (clientData) => {
        currentClient = clientData;
        document.getElementById('dashboard-client-name').innerText = currentClient.nome;
        welcomeView.style.display = 'none';
        dashboardView.style.display = 'block';
        clearDashboardCards();

        const ch = document.getElementById('calc_horas_contratadas');
        const cv = document.getElementById('calc_valor_hora');
        const ce = document.getElementById('calc_valor_hora_extra');
        if (ch) ch.value = currentClient.horas_contratadas ? decimalToInputHhMm(currentClient.horas_contratadas) : '';
        if (cv) cv.value = currentClient.valor_hora ? formatNumber(currentClient.valor_hora) : '';
        if (ce) ce.value = '';

        try {
            const res = await axios.get(`/dashboard_stats/${currentClient.id}`);
            renderDashboardCards(res.data);
        } catch (error) { console.error("Erro ao carregar stats do dashboard:", error); }

        // garante que sempre que eu mudar de cliente o extrato seja recarregado
        await loadHistory();
    };

    // SUMMARY
    const updateSummary = (history) => {
        const sumarioDiv = document.getElementById('sumarioDetalhado');
        if (!currentClient || history.length === 0) { sumarioDiv.style.display = 'none'; return; }
        const totalTrabalhadas = history.reduce((s, r) => s + r.horas_trabalhadas, 0);
        if (currentClient.horas_contratadas > 0) {
            const contratado_mensal = Number(currentClient.horas_contratadas) || 0;
            const diff = totalTrabalhadas - contratado_mensal;
            const diffText = diff > 0 ? `<span style="color:var(--color-error)">${decimalToDisplayHhMm(diff)} (extras)</span>` : `<span style="color:var(--color-success)">${decimalToDisplayHhMm(Math.abs(diff))} de saldo</span>`;

            // mostra também valores se cliente tem valor_hora definido
            let valorInfo = '';
            if (currentClient.valor_hora) {
                const valorHora = Number(currentClient.valor_hora) || 0;
                const valorContrato = contratado_mensal * valorHora;
                const valorExtras = diff > 0 ? diff * valorHora : 0;
                const valorTotal = valorContrato + valorExtras;
                valorInfo = `<br><small>
                    Contrato: R$ ${formatNumber(valorContrato)} |
                    Extras: R$ ${formatNumber(valorExtras)} |
                    Total: <strong style="color:var(--color-secondary);">R$ ${formatNumber(valorTotal)}</strong>
                </small>`;
            }

            document.getElementById('sumarioTexto').innerHTML = `
                No período visualizado:<br>
                - Horas contratadas (mensal): <strong>${decimalToDisplayHhMm(contratado_mensal)}</strong><br>
                - Horas trabalhadas: <strong>${decimalToDisplayHhMm(totalTrabalhadas)}</strong><br>
                - Diferença: ${diffText}
                ${valorInfo}
            `;
        } else {
            document.getElementById('sumarioTexto').innerHTML = `Total de <strong>${decimalToDisplayHhMm(totalTrabalhadas)}</strong> trabalhadas no período visualizado.`;
        }
        sumarioDiv.style.display = 'block';
    };

    // CLIENT LIST
    const renderClientList = (clients) => {
        clientList.innerHTML = '';
        if (clients.length === 0) { clientList.innerHTML = '<li class="no-clients">Nenhum cliente cadastrado.</li>'; return; }
        clients.forEach(client => {
            const li = document.createElement('li');
            li.innerHTML = `
                <div class="client-info"><span>${client.nome}</span></div>
                <div class="client-actions">
                    <span class="action-icon edit-icon" title="Editar Cliente">&#9998;</span>
                    <span class="action-icon delete-icon" title="Excluir Cliente">&times;</span>
                </div>`;
            li.dataset.id = client.id;
            li.querySelector('.client-info').addEventListener('click', async () => {
                try {
                    // busca dados completos do cliente e abre dashboard
                    const res = await axios.get(`/buscar_cliente/${client.id}`);
                    document.querySelectorAll('#client-list li').forEach(item => item.classList.remove('active'));
                    li.classList.add('active');
                    await showDashboardView(res.data);
                } catch (err) { showToast('Erro ao abrir cliente.', 'error'); }
            });
            li.querySelector('.edit-icon').addEventListener('click', (e) => { e.stopPropagation(); openEditClientModal(client.id); });
            li.querySelector('.delete-icon').addEventListener('click', (e) => { e.stopPropagation(); deleteClient(client.id, client.nome); });
            clientList.appendChild(li);
        });
    };

    const loadClients = async () => {
        try {
            const res = await axios.get('/clientes');
            allClients = res.data;
            renderClientList(allClients);
        } catch (error) { console.error("Erro ao carregar clientes:", error); }
    };

    // RENDER HISTORY (frontend assumes backend fornece saldo_horas_acumulado por mês)
    const renderHistory = (history) => {
        statementContainer.innerHTML = '';
        if (history.length === 0) { statementContainer.innerHTML = '<p class="no-data">Nenhum lançamento para o período selecionado.</p>'; updateSummary([]); return; }

        const groupedByMonth = history.reduce((acc, row) => {
            const key = `${String(row.mes).padStart(2, '0')}/${row.ano}`;
            if (!acc[key]) acc[key] = [];
            acc[key].push(row);
            return acc;
        }, {});

        for (const monthKey in groupedByMonth) {
            const monthEntries = groupedByMonth[monthKey];
            const monthGroup = document.createElement('div');
            monthGroup.className = 'month-group';
            monthGroup.id = `month-${monthKey.replace('/', '-')}`;
            const monthHeader = document.createElement('h4');
            monthHeader.className = 'month-header';
            monthHeader.textContent = new Date(monthKey.split('/')[1], monthKey.split('/')[0] - 1).toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
            monthGroup.appendChild(monthHeader);

            monthEntries.forEach(row => {
                const statementEntry = document.createElement('div');
                statementEntry.className = 'statement-entry';
                statementEntry.dataset.id = row.id;
                statementEntry.innerHTML = `
                    <div class="entry-header">
                        <span class="entry-date">${String(row.dia).padStart(2, '0')}/${String(row.mes).padStart(2, '0')}/${row.ano}</span>
                        <span class="entry-id">ID: ${row.id}</span>
                        <span class="entry-hours">Horas Trab.: <strong>${decimalToDisplayHhMm(row.horas_trabalhadas)}</strong></span>
                        <span class="entry-diff ${row.saldo_lancamento < 0 ? 'negative' : 'positive'}">Diferença: ${decimalToDisplayHhMm(row.saldo_lancamento)}</span>
                        <span class="entry-saldo ${row.saldo_horas_acumulado < 0 ? 'negative' : 'positive'}">Saldo acum.: ${decimalToDisplayHhMm(row.saldo_horas_acumulado)}</span>
                        <div class="entry-actions">
                            <span class="action-icon edit-icon" title="Editar Lançamento">&#9998;</span>
                            <span class="action-icon delete-icon" title="Excluir Lançamento">&times;</span>
                        </div>
                    </div>`;
                statementEntry.querySelector('.edit-icon').addEventListener('click', (e) => { e.stopPropagation(); openEditLaunchModal(row); });
                statementEntry.querySelector('.delete-icon').addEventListener('click', (e) => { e.stopPropagation(); deleteLaunch(row.id); });
                monthGroup.appendChild(statementEntry);
            });

            statementContainer.appendChild(monthGroup);
        }
        updateSummary(history);
    };

    const populateMonthFilter = () => {
        monthFilter.innerHTML = '<option value="all">Ver Todos os Lançamentos</option>';
        const uniqueMonths = [...new Set(fullHistory.map(row => `${String(row.mes).padStart(2, '0')}/${row.ano}`))];
        uniqueMonths.forEach(month => {
            const option = document.createElement('option');
            option.value = month;
            option.textContent = new Date(month.split('/')[1], month.split('/')[0] - 1).toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
            monthFilter.appendChild(option);
        });
    };

    const loadHistory = async () => {
        if (!currentClient) return;
        statementContainer.innerHTML = '<p class="no-data">Carregando histórico...</p>';
        try {
            const res = await axios.get(`/historico_mensal/${currentClient.id}`);
            fullHistory = res.data.historico;
            renderHistory(fullHistory);
            populateMonthFilter();
        } catch (err) {
            statementContainer.innerHTML = '<p class="no-data">Erro ao carregar o histórico.</p>';
        }
    };

    // CRUD helpers
    const deleteClient = async (id, name) => {
        if (confirm(`Tem certeza que deseja excluir "${name}"?\nTodos os seus registros também serão apagados.`)) {
            try {
                const res = await axios.delete(`/remover_cliente/${id}`);
                showToast(res.data.mensagem);
                loadClients();
                if (currentClient && currentClient.id === id) showWelcomeView();
            } catch (error) { showToast(error.response && error.response.data && error.response.data.erro ? error.response.data.erro : 'Erro ao excluir.', 'error'); }
        }
    };

    const deleteLaunch = async (id) => {
        if (confirm(`Tem certeza que deseja excluir o lançamento ID ${id}?`)) {
            try {
                const res = await axios.delete(`/remover_lancamento/${id}`);
                showToast(res.data.mensagem);
                await loadHistory();
            } catch (error) { showToast(error.response && error.response.data && error.response.data.erro ? error.response.data.erro : 'Erro ao excluir.', 'error'); }
        }
    };

    const openEditClientModal = async (id) => {
        try {
            const res = await axios.get(`/buscar_cliente/${id}`);
            const client = res.data;
            modalTitle.innerText = 'Editar Cliente';
            const horasInputVal = client.horas_contratadas ? decimalToInputHhMm(client.horas_contratadas) : '';
            modalForm.innerHTML = `<label for="modal-nome">Nome do Cliente</label><input type="text" id="modal-nome" value="${client.nome}" required>
                <label for="modal-horas_contratadas">Horas Contratadas (ex: 40 ou 40:30)</label><input type="text" id="modal-horas_contratadas" value="${horasInputVal}" required>
                <label for="modal-horas_monitoramento">Horas Monitoramento</label><input type="text" id="modal-horas_monitoramento" value="${client.horas_monitoramento ? decimalToInputHhMm(client.horas_monitoramento) : ''}" required>
                <label for="modal-valor_hora">Valor Hora</label><input type="text" id="modal-valor_hora" value="${formatNumber(client.valor_hora)}" required>
                <button type="submit">Atualizar Cliente</button>`;
            showModal();
            modalForm.onsubmit = async (e) => {
                e.preventDefault();
                const updatedData = {
                    nome: document.getElementById('modal-nome').value,
                    horas_contratadas: document.getElementById('modal-horas_contratadas').value,
                    horas_monitoramento: document.getElementById('modal-horas_monitoramento').value,
                    valor_hora: document.getElementById('modal-valor_hora').value
                };
                try {
                    const res2 = await axios.put(`/atualizar_cliente/${id}`, updatedData);
                    showToast(res2.data.mensagem);
                    hideModal();
                    await loadClients();
                    // se estiver vendo o cliente editado, atualiza a view e o histórico
                    if (currentClient && currentClient.id === id) {
                        const updatedClientRes = await axios.get(`/buscar_cliente/${id}`);
                        await showDashboardView(updatedClientRes.data);
                    }
                } catch (err) {
                    showToast(err.response && err.response.data && err.response.data.erro ? err.response.data.erro : 'Erro ao atualizar.', 'error');
                }
            };
        } catch (err) {
            showToast('Erro ao carregar cliente para edição.', 'error');
        }
    };

    const openEditLaunchModal = (launch) => {
        modalTitle.innerText = `Editar Lançamento ID: ${launch.id}`;
        const horasInputVal = decimalToInputHhMm(launch.horas_trabalhadas);
        modalForm.innerHTML = `<div class="form-row-triplo"><div><label for="modal-dia">Dia</label><input type="number" id="modal-dia" value="${launch.dia}" required min="1" max="31"></div><div><label for="modal-mes">Mês</label><input type="number" id="modal-mes" value="${launch.mes}" required min="1" max="12"></div><div><label for="modal-ano">Ano</label><input type="number" id="modal-ano" value="${launch.ano}" required></div></div><label for="modal-horas_trabalhadas">Horas Trabalhadas (ex: 1:30)</label><input type="text" id="modal-horas_trabalhadas" value="${horasInputVal}" required><button type="submit">Atualizar Lançamento</button>`;
        showModal();
        modalForm.onsubmit = async (e) => {
            e.preventDefault();
            const updatedData = {
                dia: document.getElementById('modal-dia').value,
                mes: document.getElementById('modal-mes').value,
                ano: document.getElementById('modal-ano').value,
                horas_trabalhadas: document.getElementById('modal-horas_trabalhadas').value
            };
            try {
                const res = await axios.put(`/atualizar_lancamento/${launch.id}`, updatedData);
                showToast(res.data.mensagem);
                hideModal();
                await loadHistory();
            } catch(err) { showToast(err.response && err.response.data && err.response.data.erro ? err.response.data.erro : 'Erro ao atualizar.', 'error'); }
        };
    };

    const openAddClientModal = () => {
        modalTitle.innerText = 'Cadastrar Novo Cliente';
        modalForm.innerHTML = `
            <label for="modal-nome">Nome do Cliente (Único)</label>
            <input type="text" id="modal-nome" required>
            <label for="modal-horas_contratadas">Horas Contratadas (ex: 40 ou 40:30)</label>
            <input type="text" id="modal-horas_contratadas" placeholder="ex: 40 ou 40:30" required>
            <label for="modal-horas_monitoramento">Horas Monitoramento</label>
            <input type="text" id="modal-horas_monitoramento" placeholder="ex: 10 ou 10:30" required>
            <label for="modal-valor_hora">Valor Hora</label>
            <input type="text" id="modal-valor_hora" placeholder="ex: 100.50" required>
            <button type="submit">Adicionar Cliente</button>
        `;
        showModal();
        modalForm.onsubmit = async (e) => {
            e.preventDefault();
            const button = modalForm.querySelector('button');
            button.innerText = 'Salvando...';
            button.disabled = true;
            const data = {
                nome: document.getElementById('modal-nome').value,
                horas_contratadas: document.getElementById('modal-horas_contratadas').value,
                horas_monitoramento: document.getElementById('modal-horas_monitoramento').value,
                valor_hora: document.getElementById('modal-valor_hora').value
            };
            try {
                const res = await axios.post('/adicionar_cliente', data);
                showToast(res.data.mensagem);
                hideModal();
                await loadClients();
                await loadGlobalStats();
            } catch (err) {
                showToast(err.response && err.response.data && err.response.data.erro ? err.response.data.erro : 'Erro ao cadastrar.', 'error');
            } finally {
                button.innerText = 'Adicionar Cliente';
                button.disabled = false;
            }
        };
    };

    // Eventos
    showAddClientModalBtn.addEventListener('click', openAddClientModal);

    formImportGlpi.addEventListener('submit', async function(e) {
        e.preventDefault();
        const button = this.querySelector('button');
        const fileInput = document.getElementById('glpi-input');
        if (fileInput.files.length === 0) { showToast('Por favor, selecione um ficheiro .csv ou .xlsx para importar.', 'error'); return; }
        button.innerText = 'Importando...'; button.disabled = true;
        const formData = new FormData();
        formData.append('relatorio', fileInput.files[0]);
        try {
            const res = await axios.post('/importar_relatorio_glpi', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
            showToast(res.data.mensagem, 'success');
            fileInput.value = '';
            await loadClients();
            await loadGlobalStats();
        } catch (err) {
            showToast(err.response && err.response.data && err.response.data.erro ? err.response.data.erro : 'Erro ao importar relatório.', 'error');
        } finally { button.innerText = 'Importar Relatório'; button.disabled = false; }
    });

    document.getElementById('search-client-list').addEventListener('input', (e) => {
        const filter = e.target.value.toLowerCase();
        const filteredClients = allClients.filter(c => c.nome.toLowerCase().includes(filter));
        renderClientList(filteredClients);
    });

    document.querySelectorAll('.tab-link').forEach(link => {
        link.addEventListener('click', function(e) {
            e.preventDefault();
            document.querySelectorAll('.tab-link, .tab-content').forEach(el => el.classList.remove('active'));
            this.classList.add('active');
            const tabId = this.getAttribute('href');
            document.querySelector(tabId).classList.add('active');
            if (tabId === '#tab-historico' && currentClient) { loadHistory(); }
        });
    });

    monthFilter.addEventListener('change', () => {
        const selectedMonth = monthFilter.value;
        idSearch.value = '';
        if (selectedMonth === 'all') { renderHistory(fullHistory); }
        else {
            const [mes, ano] = selectedMonth.split('/');
            const filteredHistory = fullHistory.filter(row => String(row.mes).padStart(2, '0') == mes && String(row.ano) == ano);
            renderHistory(filteredHistory);
        }
    });

    idSearch.addEventListener('input', () => {
        const searchId = idSearch.value;
        monthFilter.value = 'all';
        if (!searchId) { renderHistory(fullHistory); return; }
        const filteredHistory = fullHistory.filter(row => String(row.id).includes(searchId));
        renderHistory(filteredHistory);
    });

    // === CORREÇÃO AQUI: enviar horas_trabalhadas (não horas_utilizadas) ===
    document.getElementById('formControle').addEventListener('submit', async function(e) {
        e.preventDefault();
        if (!currentClient) { showToast('Selecione um cliente antes de lançar horas.', 'error'); return; }
        try {
            const res = await axios.post('/adicionar_controle_mensal', {
                cliente_id: currentClient.id,
                dia: document.getElementById('dia').value,
                mes: document.getElementById('mes').value,
                ano: document.getElementById('ano').value,
                horas_trabalhadas: document.getElementById('horas_utilizadas').value // <- CORRIGIDO
            });
            showToast(res.data.mensagem);
            this.reset();
            await loadHistory();
            await showDashboardView(currentClient);
        } catch (err) {
            showToast(err.response && err.response.data && err.response.data.erro ? err.response.data.erro : 'Erro ao salvar.', 'error');
        }
    });

    // Simulador
    document.getElementById('formCalculo').addEventListener('submit', async function(e) {
        e.preventDefault();
        try {
            const horas_trabalhadas = document.getElementById('calc_horas_trabalhadas').value;
            const horas_contratadas = document.getElementById('calc_horas_contratadas').value;
            const valor_hora = document.getElementById('calc_valor_hora').value;
            const valor_hora_extra = document.getElementById('calc_valor_hora_extra').value;

            const res = await axios.post('/calcular', {
                horas_trabalhadas: horas_trabalhadas,
                horas_contratadas: horas_contratadas,
                valor_hora: valor_hora,
                valor_hora_extra: valor_hora_extra
            });

            const ht_dec = parseHourInputToDecimal(horas_trabalhadas);
            const hc_dec = parseHourInputToDecimal(horas_contratadas);
            const horasExtras = Math.max(0, ht_dec - hc_dec);

            document.getElementById('resultadoCalculo').innerHTML = `
                <b>Contrato:</b> R$ ${formatNumber(res.data.valor_contrato)} | 
                <b>Extras:</b> R$ ${formatNumber(res.data.valor_extras)} | 
                <strong style="color: var(--color-secondary);">Total: R$ ${formatNumber(res.data.total)}</strong>
                <br><small>
                    Horas dentro do contrato: ${decimalToDisplayHhMm(hc_dec)} |
                    Horas extras: ${decimalToDisplayHhMm(horasExtras)}
                </small>
            `;
        } catch (error) {
            document.getElementById('resultadoCalculo').innerText = 'Erro ao calcular.';
        }
    });

    // Inicial
    loadClients();
    loadGlobalStats();
});
