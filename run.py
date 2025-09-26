from waitress import serve
from app import app

if __name__ == '__main__':
    print("Servidor de produção iniciado em http://192.168.0.165:5000")
    serve(app, host='192.168.0.165', port=5000)

    # O servidor está em execução