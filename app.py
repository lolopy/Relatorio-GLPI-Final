# -*- coding: utf-8 -*-
from flask import Flask, request, jsonify, render_template
import sqlite3
import pandas as pd
from datetime import datetime
import io
import re

app = Flask(__name__)

# --- FUNÇÕES AUXILIARES ---

def converter_hora_para_float(tempo_str):
    """
    Converte strings de tempo (ex: '1 horas 30 minutos' ou '01:30:00') para float (horas decimais).
    """
    if tempo_str is None:
        return 0.0
    
    # Garante que tempo_str é uma string antes de processar (lida com float/nan)
    if not isinstance(tempo_str, str):
        tempo_str = str(tempo_str)
        
    tempo_str = tempo_str.strip().lower().replace(',', '.')
    
    # Se for nan (de uma célula vazia), retorna 0 imediatamente
    if tempo_str == 'nan':
        return 0.0
    
    # 1. Tenta formato GLPI (ex: '1 horas 30 minutos')
    if 'hora' in tempo_str or 'minuto' in tempo_str:
        total_minutos = 0
        
        # Expressão regular para encontrar "X hora(s)" ou "Y minuto(s)"
        horas_match = re.search(r'(\d+)\s+hora', tempo_str)
        minutos_match = re.search(r'(\d+)\s+minuto', tempo_str)
        
        if horas_match:
            total_minutos += int(horas_match.group(1)) * 60
        if minutos_match:
            total_minutos += int(minutos_match.group(1))
            
        return total_minutos / 60.0

    # 2. Tenta formato HH:MM:SS
    parts = tempo_str.split(':')
    try:
        if len(parts) == 3:  # HH:MM:SS
            h, m, s = map(int, parts)
            return h + (m / 60.0) + (s / 3600.0)
        elif len(parts) == 2:  # HH:MM
            h, m = map(int, parts)
            return h + (m / 60.0)
        else:
            # 3. Tenta converter direto para float
            return float(tempo_str)
    except (ValueError, TypeError):
        try:
            return float(tempo_str)
        except Exception:
            return 0.0


def init_db():
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()

    # Tabela cliente
    c.execute('''CREATE TABLE IF NOT EXISTS cliente (
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  nome TEXT NOT NULL UNIQUE,
                  horas_contratadas REAL,
                  valor_hora REAL,
                  horas_monitoramento REAL
              )''')

    # Tabela controle_mensal
    c.execute('''CREATE TABLE IF NOT EXISTS controle_mensal (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cliente_id INTEGER NOT NULL,
            dia INTEGER,
            mes INTEGER,
            ano INTEGER,
            horas_trabalhadas REAL,
            monitoramento_utilizado REAL,
            FOREIGN KEY (cliente_id) REFERENCES cliente(id) ON DELETE CASCADE
        )''')
    conn.execute('PRAGMA foreign_keys = ON;')
    conn.commit()
    conn.close()

# inicializa DB
init_db()

# --- ROTAS ---

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/global_stats', methods=['GET'])
def global_stats():
    conn = sqlite3.connect('clientes.db')
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    total_clientes = c.execute("SELECT COUNT(*) FROM cliente").fetchone()[0]
    total_horas_lancadas_result = c.execute("SELECT SUM(horas_trabalhadas) FROM controle_mensal").fetchone()
    total_horas_lancadas = total_horas_lancadas_result[0] if total_horas_lancadas_result[0] is not None else 0.0

    # custo total usando valor_hora cadastrado dos clientes
    custo_total = 0.0
    lancamentos = c.execute('''
        SELECT cm.horas_trabalhadas AS ht, IFNULL(c.valor_hora, 0) AS vh
        FROM controle_mensal cm
        JOIN cliente c ON cm.cliente_id = c.id
    ''').fetchall()
    for l in lancamentos:
        custo_total += (l['ht'] or 0.0) * (l['vh'] or 0.0)

    conn.close()
    return jsonify({'total_clientes': total_clientes, 'total_horas_lancadas': total_horas_lancadas, 'custo_total_faturado': custo_total})

@app.route('/dashboard_stats/<int:cliente_id>', methods=['GET'])
def dashboard_stats(cliente_id):
    conn = sqlite3.connect('clientes.db')
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    cliente_info = c.execute("SELECT * FROM cliente WHERE id = ?", (cliente_id,)).fetchone()
    if not cliente_info:
        conn.close()
        return jsonify({'erro': 'Cliente não encontrado'}), 404

    # total horas no mês atual
    hoje = datetime.now()
    mes_atual, ano_atual = hoje.month, hoje.year
    total_horas_mes_atual_result = c.execute('SELECT SUM(horas_trabalhadas) FROM controle_mensal WHERE cliente_id = ? AND mes = ? AND ano = ?', (cliente_id, mes_atual, ano_atual)).fetchone()
    total_horas_mes_atual = total_horas_mes_atual_result[0] if total_horas_mes_atual_result[0] is not None else 0.0

    # saldo do mês atual (reinicia por mês): horas_contratadas - horas_trabalhadas_no_mes
    horas_contratadas = cliente_info['horas_contratadas'] or 0.0
    saldo_mes_atual = horas_contratadas - total_horas_mes_atual
    # custo estimado
    valor_hora = cliente_info['valor_hora'] or 0.0
    custo_estimado = total_horas_mes_atual * valor_hora

    conn.close()
    return jsonify({'horas_mes_atual': total_horas_mes_atual, 'saldo_acumulado_geral': saldo_mes_atual, 'custo_estimado_mes': custo_estimado})

@app.route('/importar_relatorio_glpi', methods=['POST'])
def importar_relatorio_glpi():
    if 'relatorio' not in request.files:
        return jsonify({'erro': 'Nenhum ficheiro enviado.'}), 400
    file = request.files['relatorio']
    if file.filename == '':
        return jsonify({'erro': 'Nenhum ficheiro selecionado.'}), 400
    
    file_content = file.read()
    df = None
    
    # Tentativa robusta de leitura com múltiplas codificações e forçando dtype=str
    for encoding in ['latin1', 'iso-8859-1', 'utf-8']:
        try:
            # Tenta ler o CSV com o delimitador ';' e força dtype=str
            df = pd.read_csv(io.StringIO(file_content.decode(encoding)), sep=';', dtype=str)
            break
        except Exception:
            continue

    if df is None:
        return jsonify({'erro': 'Erro ao ler o ficheiro CSV. Nenhuma codificação (latin1, iso-8859-1, utf-8) funcionou com o delimitador ";".'}), 500

    # 1. Limpeza de colunas 'Unnamed' (se houver) e Mapeamento de Colunas
    df = df.loc[:, ~df.columns.str.contains('^Unnamed')]

    # Mapeamento de colunas baseado nos nomes reais dos seus CSVs
    colunas_map = {}
    
    # Normalização de Nomes de Clientes (Entidade é a chave)
    if 'Entidade' in df.columns:
        colunas_map['cliente_entidade'] = 'Entidade'
    else:
        return jsonify({'erro': 'Coluna obrigatória "Entidade" não encontrada.'}), 400
    
    # Normalização de Duração
    if 'Duração total' in df.columns:
        colunas_map['duracao'] = 'Duração total'
    else:
        # Tenta buscar a coluna Duração total com artefatos de encoding
        for col in df.columns:
            if 'Dura' in col and 'total' in col:
                colunas_map['duracao'] = col
                break
        if 'duracao' not in colunas_map:
            return jsonify({'erro': 'Coluna obrigatória "Duração total" não encontrada.'}), 400

    # Normalização de Data (Data de abertura é a chave)
    if 'Data de abertura' in df.columns:
        colunas_map['data'] = 'Data de abertura'
    else:
        # Tenta buscar a coluna Data de abertura com artefatos de encoding
        for col in df.columns:
            if 'Data' in col and 'abertura' in col:
                colunas_map['data'] = col
                break
        if 'data' not in colunas_map:
            return jsonify({'erro': 'Coluna obrigatória "Data de abertura" não encontrada.'}), 400

    # Normalização de Título e Técnico (para descrição)
    colunas_map['titulo'] = 'Título' if 'Título' in df.columns else None
    colunas_map['tecnico'] = 'Atribuído - Técnico' if 'Atribuído - Técnico' in df.columns else None
    
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()
    
    clientes_criados, lancamentos_adicionados, lancamentos_ignorados = 0, 0, 0
    erros = []

    for index, row in df.iterrows():
        try:
            # 2. Extração de Dados Robustos (Lidando com 'nan')
            entidade_raw = str(row.get(colunas_map['cliente_entidade']) or '').strip()
            data_abertura_str = str(row.get(colunas_map['data']) or '').strip()
            horas_str = str(row.get(colunas_map['duracao']) or '').strip() 
            
            # **IGNORA SE VAZIO OU NAN**
            if not entidade_raw or entidade_raw.lower() == 'nan' or \
               not data_abertura_str or data_abertura_str.lower() == 'nan' or \
               not horas_str or horas_str.lower() == 'nan':
                continue
                
            # Extrai nome do cliente (Mauá)
            nome_cliente_glpi = entidade_raw.split('>')[-1].strip()

            # 3. Busca e criação de cliente
            c.execute("SELECT id FROM cliente WHERE nome LIKE ?", ('%' + nome_cliente_glpi + '%',))
            cliente_existente = c.fetchone()
            
            cliente_id = None
            if cliente_existente:
                cliente_id = cliente_existente[0]
            else:
                c.execute('INSERT INTO cliente (nome, horas_contratadas, valor_hora, horas_monitoramento) VALUES (?, ?, ?, ?)', (nome_cliente_glpi, 0, 0, 0))
                conn.commit()
                cliente_id = c.lastrowid
                clientes_criados += 1

            # 4. Converter horas e data
            horas_trabalhadas = converter_hora_para_float(horas_str)
            if horas_trabalhadas <= 0:
                continue

            try:
                # Formato DD/MM/YYYY HH:MM (comum no GLPI)
                data_lancamento = datetime.strptime(data_abertura_str, '%d/%m/%Y %H:%M')
            except ValueError:
                erros.append(f"Data inválida na linha {index+2}: {data_abertura_str}")
                continue

            dia, mes, ano = data_lancamento.day, data_lancamento.month, data_lancamento.year
            
            titulo = row.get(colunas_map.get('titulo')) or 'Sem título'
            tecnico = row.get(colunas_map.get('tecnico')) or 'Não Atribuído'
            descricao = f"GLPI - {titulo} (Técnico: {tecnico})"

            # 5. Inserir no controle_mensal (com prevenção de duplicatas)
            existing = c.execute('''
                SELECT id FROM controle_mensal
                WHERE cliente_id = ? AND dia = ? AND mes = ? AND ano = ? AND ABS(horas_trabalhadas - ?) < 0.01
            ''', (cliente_id, dia, mes, ano, horas_trabalhadas)).fetchone()

            if existing:
                lancamentos_ignorados += 1
            else:
                params = (cliente_id, dia, mes, ano, horas_trabalhadas, 0)
                c.execute('INSERT INTO controle_mensal (cliente_id, dia, mes, ano, horas_trabalhadas, monitoramento_utilizado) VALUES (?, ?, ?, ?, ?, ?)', params)
                lancamentos_adicionados += 1
        except Exception as e:
            erros.append(f"Erro ao processar a linha {index+2}: {str(e)}")

    conn.commit()
    conn.close()

    mensagem = f"Importação concluída! {clientes_criados} novos clientes criados, {lancamentos_adicionados} lançamentos adicionados."
    if lancamentos_ignorados:
        mensagem += f" {lancamentos_ignorados} lançamentos duplicados foram ignorados."
    if erros:
        mensagem_erros = ", ".join(erros[:5])
        mensagem += f" Ocorreram {len(erros)} erros. Detalhes (5 primeiros): {mensagem_erros}..."
    
    return jsonify({'mensagem': mensagem}), 200

@app.route('/clientes', methods=['GET'])
def get_clientes():
    conn = sqlite3.connect('clientes.db')
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    try:
        c.execute("SELECT id, nome FROM cliente ORDER BY nome ASC")
        clientes = [dict(row) for row in c.fetchall()]
        return jsonify(clientes)
    except Exception as e:
        # Adicionado tratamento de erro no servidor para a rota /clientes
        print(f"ERRO CRÍTICO NA ROTA /clientes: {e}") 
        return jsonify({'erro': 'Erro interno ao buscar clientes.'}), 500
    finally:
        conn.close()

@app.route('/adicionar_cliente', methods=['POST'])
def adicionar_cliente():
    data = request.json
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()
    try:
        nome = data.get('nome')
        horas_contratadas = converter_hora_para_float(data.get('horas_contratadas'))
        valor_hora = converter_hora_para_float(data.get('valor_hora'))
        horas_monitoramento = converter_hora_para_float(data.get('horas_monitoramento'))
        c.execute('INSERT INTO cliente (nome, horas_contratadas, valor_hora, horas_monitoramento) VALUES (?, ?, ?, ?)', (nome, horas_contratadas, valor_hora, horas_monitoramento))
        conn.commit()
        return jsonify({'mensagem': 'Cliente adicionado com sucesso!'}), 201
    except sqlite3.IntegrityError:
        return jsonify({'erro': 'Já existe um cliente com este nome.'}), 409
    except Exception as e:
        return jsonify({'erro': f'Erro: {str(e)}'}), 500
    finally:
        conn.close()

@app.route('/atualizar_cliente/<int:cliente_id>', methods=['PUT'])
def atualizar_cliente(cliente_id):
    data = request.json
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()
    try:
        nome = data.get('nome')
        horas_contratadas = converter_hora_para_float(data.get('horas_contratadas'))
        valor_hora = converter_hora_para_float(data.get('valor_hora'))
        horas_monitoramento = converter_hora_para_float(data.get('horas_monitoramento'))
        c.execute('UPDATE cliente SET nome = ?, horas_contratadas = ?, valor_hora = ?, horas_monitoramento = ? WHERE id = ?', (nome, horas_contratadas, valor_hora, horas_monitoramento, cliente_id))
        conn.commit()
        if c.rowcount == 0:
            return jsonify({'erro': 'Cliente não encontrado.'}), 404
        return jsonify({'mensagem': 'Cliente atualizado com sucesso!'}), 200
    except sqlite3.IntegrityError:
        return jsonify({'erro': 'Já existe outro cliente com este nome.'}), 409
    except Exception as e:
        return jsonify({'erro': f'Erro: {str(e)}'}), 500
    finally:
        conn.close()

@app.route('/remover_cliente/<int:cliente_id>', methods=['DELETE'])
def remover_cliente(cliente_id):
    conn = sqlite3.connect('clientes.db')
    conn.execute('PRAGMA foreign_keys = ON;')
    c = conn.cursor()
    try:
        c.execute("DELETE FROM cliente WHERE id = ?", (cliente_id,))
        conn.commit()
        if c.rowcount > 0:
            return jsonify({'mensagem': 'Cliente removido com sucesso!'}), 200
        else:
            return jsonify({'erro': 'Cliente não encontrado.'}), 404
    except Exception as e:
        return jsonify({'erro': str(e)}), 500
    finally:
        conn.close()

@app.route('/buscar_cliente/<int:cliente_id>', methods=['GET'])
def buscar_cliente(cliente_id):
    conn = sqlite3.connect('clientes.db')
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    c.execute("SELECT * FROM cliente WHERE id = ?", (cliente_id,))
    cliente = c.fetchone()
    conn.close()
    if cliente:
        return jsonify(dict(cliente))
    return jsonify({'erro': 'Cliente não encontrado'}), 404

@app.route('/adicionar_controle_mensal', methods=['POST'])
def adicionar_controle_mensal():
    data = request.json
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()
    try:
        # CORREÇÃO: Lê 'horas_trabalhadas' do JSON (o que o JS agora envia)
        params = (data['cliente_id'], data['dia'], data['mes'], data['ano'], converter_hora_para_float(data.get('horas_trabalhadas')), 0)
        c.execute('INSERT INTO controle_mensal (cliente_id, dia, mes, ano, horas_trabalhadas, monitoramento_utilizado) VALUES (?, ?, ?, ?, ?, ?)', params)
        conn.commit()
        return jsonify({'mensagem': 'Lançamento salvo com sucesso!'})
    except Exception as e:
        return jsonify({'erro': f'Erro no servidor: {str(e)}'}), 500
    finally:
        conn.close()

@app.route('/remover_lancamento/<int:lancamento_id>', methods=['DELETE'])
def remover_lancamento(lancamento_id):
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()
    try:
        c.execute("DELETE FROM controle_mensal WHERE id = ?", (lancamento_id,))
        conn.commit()
        if c.rowcount > 0:
            return jsonify({'mensagem': 'Lançamento removido com sucesso!'}), 200
        else:
            return jsonify({'erro': 'Lançamento não encontrado.'}), 404
    except Exception as e:
        return jsonify({'erro': str(e)}), 500
    finally:
        conn.close()

@app.route('/atualizar_lancamento/<int:lancamento_id>', methods=['PUT'])
def atualizar_lancamento(lancamento_id):
    data = request.json
    conn = sqlite3.connect('clientes.db')
    c = conn.cursor()
    try:
        params = (data['dia'], data['mes'], data['ano'], converter_hora_para_float(data['horas_trabalhadas']), lancamento_id)
        c.execute('UPDATE controle_mensal SET dia = ?, mes = ?, ano = ?, horas_trabalhadas = ? WHERE id = ?', params)
        conn.commit()
        if c.rowcount > 0:
            return jsonify({'mensagem': 'Lançamento atualizado com sucesso!'}), 200
        else:
            return jsonify({'erro': 'Lançamento não encontrado.'}), 404
    except Exception as e:
        return jsonify({'erro': str(e)}), 500
    finally:
        conn.close()

@app.route('/historico_mensal/<int:cliente_id>', methods=['GET'])
def historico_mensal(cliente_id):
    conn = sqlite3.connect('clientes.db')
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    cliente_info = c.execute("SELECT * FROM cliente WHERE id = ?", (cliente_id,)).fetchone()
    if not cliente_info:
        conn.close()
        return jsonify({'erro': 'Cliente não encontrado'}), 404

    # pega histórico ordenado cronologicamente (asc) para processar mês a mês
    historico_db = c.execute('SELECT * FROM controle_mensal WHERE cliente_id = ? ORDER BY ano ASC, mes ASC, dia ASC', (cliente_id,)).fetchall()
    conn.close()

    if not historico_db:
        return jsonify({'nome_cliente': cliente_info['nome'], 'historico': []})

    historico_processado = []
    # vamos processar por mês: para cada novo mês reiniciamos o saldo (saldo = horas_contratadas do cliente)
    horas_contratadas_cliente = cliente_info['horas_contratadas'] or 0.0
    current_month = None
    saldo_no_mes = 0.0

    # percorre cronologicamente
    for row in historico_db:
        row_dict = dict(row)
        mes_ano = (row['mes'], row['ano'])
        if mes_ano != current_month:
            # novo mês: inicializa saldo com horas contratadas daquele mês
            current_month = mes_ano
            saldo_no_mes = horas_contratadas_cliente

        horas_trab = row['horas_trabalhadas'] or 0.0
        # saldo_lancamento (apresentacional): horas_contratadas - horas_trabalhadas_do_lancamento
        saldo_lancamento = (horas_contratadas_cliente - horas_trab) if horas_contratadas_cliente > 0 else -horas_trab
        # atualiza saldo corrido do mês (decrementa pelas horas do lançamento)
        saldo_no_mes -= horas_trab

        row_dict.update({
            'horas_contratadas': horas_contratadas_cliente,
            'monitoramento_disponivel': cliente_info['horas_monitoramento'] or 0.0,
            'saldo_lancamento': saldo_lancamento,
            'saldo_horas_acumulado': saldo_no_mes
        })
        historico_processado.append(row_dict)

    # retorna em ordem descendente (mais recente primeiro) — front espera histórico com lançamentos recentes primeiro
    historico_processado.reverse()
    return jsonify({'nome_cliente': cliente_info['nome'], 'historico': historico_processado})

@app.route('/calcular', methods=['POST'])
def calcular():
    data = request.json
    horas_trabalhadas = converter_hora_para_float(data.get('horas_trabalhadas'))
    horas_contratadas = converter_hora_para_float(data.get('horas_contratadas'))
    valor_hora = converter_hora_para_float(data.get('valor_hora'))
    valor_hora_extra = converter_hora_para_float(data.get('valor_hora_extra'))

    valor_contrato = valor_hora * horas_contratadas
    horas_extras = max(0, horas_trabalhadas - horas_contratadas)
    valor_extras = horas_extras * valor_hora_extra
    total = valor_contrato + valor_extras

    return jsonify({'valor_contrato': valor_contrato, 'valor_extras': valor_extras, 'total': total})

if __name__ == '__main__':
    app.run(debug=True)