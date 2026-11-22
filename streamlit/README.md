# Basa43 Auditoría Forense — Módulo Streamlit Producción

Aplicación analítica en **Python + Streamlit** lista para ejecutarse localmente, en contenedor Docker o desplegarse en **Streamlit Community Cloud** directamente desde GitHub.

## Ejecución Local
```bash
cd streamlit
pip install -r requirements.txt
streamlit run app.py
```

## Despliegue en Streamlit Community Cloud
1. Publique el repositorio completo en GitHub (desde la pestaña **Nube, K8s y Terraform** en Basa43 o usando `scripts/publish-github.sh`).
2. Abra **Streamlit Cloud Deploy** apuntando a:
   - **Branch**: `main`
   - **Main file path**: `streamlit/app.py`
3. (Opcional) En **Advanced settings → Secrets** agregue `GEMINI_API_KEY = "tu_clave"` para habilitar la investigación web IA dentro de Streamlit.
