Como visualizar o conteúdo do banco?
Você pode abrir o arquivo clientes.db com:

1. DB Browser for SQLite (GUI visual)
Site: https://sqlitebrowser.org/

Instale e abra o arquivo .db com ele.

Veja, edite, adicione ou exclua registros facilmente.

2. Linha de comando (mais técnico)

No terminal (onde o .db está):


sqlite3 clientes.db

Dentro dele:


.tables           -- mostra as tabelas
SELECT * FROM cliente;  -- mostra todos os clientes
.quit             -- para sair