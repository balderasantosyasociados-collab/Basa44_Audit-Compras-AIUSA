import io
import json
import os
import zipfile
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd
import requests
import streamlit as st

try:
    from google import genai
    from google.genai import types as genai_types
    HAS_GENAI = True
except Exception:
    HAS_GENAI = False

DGCP_API_BASE = "https://datosabiertos.dgcp.gob.do/api-dgcp/v1"
PORTAL_BASE = "https://comunidad.comprasdominicana.gob.do"

AUDIT_TYPES: Dict[str, Dict[str, Any]] = {
    "forense_integral": {
        "name": "Auditoría Forense Integral (ISSAI 4000 / Ley 340-06)",
        "weights": {
            "THRESHOLD": 1.2,
            "SPLITTING": 1.3,
            "PUBLICITY": 1.0,
            "LEADTIME": 1.0,
            "FORENSIC_AI": 1.4,
            "PLANNING_PACC": 1.2,
            "SUPPLIER_FORENSIC": 1.5,
        },
    },
    "cumplimiento_normativo": {
        "name": "Cumplimiento Normativo y Legal (Ley 340-06 / Dec. 416-23)",
        "weights": {
            "THRESHOLD": 1.5,
            "SPLITTING": 1.4,
            "PUBLICITY": 1.3,
            "LEADTIME": 1.4,
            "FORENSIC_AI": 1.0,
            "PLANNING_PACC": 1.3,
            "SUPPLIER_FORENSIC": 1.2,
        },
    },
    "financiera_presupuestaria": {
        "name": "Financiera, Presupuestaria y PACC (SIGEF / CCPC)",
        "weights": {
            "THRESHOLD": 1.2,
            "SPLITTING": 1.1,
            "PUBLICITY": 0.9,
            "LEADTIME": 0.8,
            "FORENSIC_AI": 1.3,
            "PLANNING_PACC": 1.5,
            "SUPPLIER_FORENSIC": 1.1,
        },
    },
    "desempeno_eficiencia": {
        "name": "Desempeño y Eficiencia (ISSAI 3000)",
        "weights": {
            "THRESHOLD": 1.0,
            "SPLITTING": 1.2,
            "PUBLICITY": 1.0,
            "LEADTIME": 1.3,
            "FORENSIC_AI": 1.4,
            "PLANNING_PACC": 1.4,
            "SUPPLIER_FORENSIC": 1.0,
        },
    },
    "ti_datos_ocds": {
        "name": "Integridad Digital y Datos Abiertos (OCDS)",
        "weights": {
            "THRESHOLD": 1.0,
            "SPLITTING": 1.1,
            "PUBLICITY": 1.6,
            "LEADTIME": 1.1,
            "FORENSIC_AI": 1.1,
            "PLANNING_PACC": 1.2,
            "SUPPLIER_FORENSIC": 1.3,
        },
    },
    "control_interno_nobaci": {
        "name": "Control Interno y Gobernanza (NOBACI / COSO)",
        "weights": {
            "THRESHOLD": 1.2,
            "SPLITTING": 1.3,
            "PUBLICITY": 1.2,
            "LEADTIME": 1.2,
            "FORENSIC_AI": 1.2,
            "PLANNING_PACC": 1.4,
            "SUPPLIER_FORENSIC": 1.4,
        },
    },
}

THRESHOLDS_RD = {
    "Compra Directa": 248528.0,
    "Compra Menor": 1863961.0,
    "Comparación de Precios": 7988407.0,
}


def safe_float(val: Any) -> float:
    try:
        return float(val) if val is not None and val != "" else 0.0
    except Exception:
        return 0.0


def parse_iso_date(val: Any) -> Optional[datetime]:
    if not val:
        return None
    s = str(val).strip()[:10]
    try:
        return datetime.strptime(s, "%Y-%m-%d")
    except Exception:
        return None


def map_modality(raw: Any) -> str:
    s = str(raw or "").lower()
    if "umbral" in s or "direct" in s:
        return "Compra Directa"
    if "menor" in s:
        return "Compra Menor"
    if "compar" in s:
        return "Comparación de Precios"
    if "licit" in s:
        return "Licitación Pública"
    return "Compra Menor"


def safe_url(raw: Any) -> str:
    s = str(raw or "").strip()
    if s.startswith("https://") or s.startswith("http://"):
        return s
    return ""


@st.cache_data(ttl=1800, show_spinner=False)
def fetch_dgcp_entities() -> List[Dict[str, Any]]:
    resp = requests.get(f"{DGCP_API_BASE}/unidades_compra?limit=1500", timeout=20)
    resp.raise_for_status()
    payload = resp.json()
    content = payload.get("payload", {}).get("content", [])
    entities = []
    for item in content:
        uc = item.get("codigo_unidad_compra")
        if not uc:
            continue
        entities.append(
            {
                "unitCode": int(uc),
                "name": str(item.get("unidad_compra") or "").strip(),
                "acronym": str(item.get("siglas") or "").strip(),
                "type": str(item.get("tipo_institucion") or "").strip(),
                "status": str(item.get("estado") or "ACTIVA").strip(),
            }
        )
    entities.sort(key=lambda e: (0 if e["unitCode"] == 581 else 1, e["name"]))
    return entities


@st.cache_data(ttl=1800, show_spinner=False)
def fetch_dgcp_supplier(rpe: str) -> Optional[Dict[str, Any]]:
    clean = str(rpe or "").strip()
    if not clean or clean.lower() in {"n/a", "null", "none"}:
        return None
    try:
        resp = requests.get(f"{DGCP_API_BASE}/proveedores", params={"rpe": clean}, timeout=10)
        if not resp.ok:
            return None
        content = resp.json().get("payload", {}).get("content", [])
        if not content:
            return None
        item = content[0]
        return {
            "rnc": str(item.get("numero_documento") or clean),
            "razonSocial": str(item.get("razon_social") or ""),
            "estado": str(item.get("estado") or "Desconocido"),
            "fechaCreacion": str(item.get("fecha_creacion_empresa") or "")[:10],
        }
    except Exception:
        return None


def investigate_dgcp(
    unit_code: int, start_year: int, end_year: int, max_records: int
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    proc_resp = requests.get(
        f"{DGCP_API_BASE}/procesos",
        params={"unidad_compra": unit_code, "limit": min(max_records, 250), "page": 1},
        timeout=25,
    )
    proc_resp.raise_for_status()
    raw_procs = proc_resp.json().get("payload", {}).get("content", [])

    contracts_by_code: Dict[str, Dict[str, Any]] = {}
    try:
        c_resp = requests.get(
            f"{DGCP_API_BASE}/contratos",
            params={"unidad_compra": unit_code, "limit": min(max_records, 250), "page": 1},
            timeout=25,
        )
        if c_resp.ok:
            for c in c_resp.json().get("payload", {}).get("content", []):
                code = str(c.get("codigo_proceso") or "").strip()
                if code and code not in contracts_by_code:
                    contracts_by_code[code] = c
    except Exception:
        pass

    filtered = []
    years_found = set()
    for p in raw_procs:
        pub_raw = str(p.get("fecha_publicacion") or "")[:10]
        if len(pub_raw) >= 4 and pub_raw[:4].isdigit():
            y = int(pub_raw[:4])
            years_found.add(y)
            if y < start_year or y > end_year:
                continue
        filtered.append(p)
        if len(filtered) >= max_records:
            break

    # Enrich up to 35 unique supplier RPEs
    unique_rpes: List[str] = []
    for p in filtered:
        c = contracts_by_code.get(str(p.get("codigo_proceso") or "").strip())
        if c and c.get("rpe"):
            rpe_val = str(c["rpe"]).strip()
            if rpe_val and rpe_val not in unique_rpes:
                unique_rpes.append(rpe_val)
        if len(unique_rpes) >= 35:
            break

    suppliers = {rpe: fetch_dgcp_supplier(rpe) for rpe in unique_rpes}

    normalized: List[Dict[str, Any]] = []
    for p in filtered:
        code = str(p.get("codigo_proceso") or "").strip()
        if not code:
            continue
        c = contracts_by_code.get(code)
        rpe = str(c.get("rpe") or "").strip() if c else ""
        sup = suppliers.get(rpe) if rpe else None

        presupuesto = safe_float(p.get("monto_estimado"))
        monto_contratado = safe_float(c.get("valor_contratado")) if c else 0.0
        monto = monto_contratado if monto_contratado > 0 else presupuesto

        normalized.append(
            {
                "codigo": code,
                "modalidad": map_modality(p.get("modalidad")),
                "objeto": str(p.get("descripcion") or "Proceso DGCP").strip(),
                "fechaPub": str(p.get("fecha_publicacion") or "")[:10],
                "fechaApe": str(p.get("fecha_apertura_ofertas") or p.get("fecha_publicacion") or "")[:10],
                "presupuesto": presupuesto,
                "monto": monto,
                "proveedor": (
                    str(c.get("razon_social") or sup.get("razonSocial") if sup else "")
                    if c
                    else f"Estado: {p.get('estado_proceso') or 'En trámite'}"
                ).strip(),
                "rnc": (sup["rnc"] if sup else rpe) if c else "Sin adjudicación",
                "supplierStatus": sup["estado"] if sup else "",
                "supplierCreatedAt": sup["fechaCreacion"] if sup else "",
                "plannedPacc": str(p.get("adquisicion_planeada") or "").strip().lower() == "si",
                "noPaccJustification": str(p.get("justificacion_no_pacc") or "").strip(),
                "exceptionType": str(p.get("tipo_excepcion") or "").strip(),
                "processStatus": str(p.get("estado_proceso") or "").strip(),
                "sourceUrl": safe_url(p.get("url")),
                "contractUrl": safe_url(c.get("url_contrato")) if c else "",
            }
        )

    meta = {
        "totalFetched": len(raw_procs),
        "matchedContracts": sum(1 for r in normalized if r["contractUrl"]),
        "enrichedSuppliers": sum(1 for v in suppliers.values() if v),
        "yearsFound": sorted(years_found),
    }
    return normalized, meta


def evaluate_audit(
    processes: List[Dict[str, Any]], audit_type_id: str
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    weights = AUDIT_TYPES[audit_type_id]["weights"]
    audited: List[Dict[str, Any]] = []
    findings: List[Dict[str, Any]] = []

    # Group by supplier RNC + year + modality for real splitting check
    peer_groups: Dict[Tuple[str, str, str], float] = {}
    peer_counts: Dict[Tuple[str, str, str], int] = {}
    for p in processes:
        rnc = p["rnc"]
        if rnc and rnc != "Sin adjudicación":
            key = (rnc, p["fechaPub"][:4], p["modalidad"])
            peer_groups[key] = peer_groups.get(key, 0.0) + p["monto"]
            peer_counts[key] = peer_counts.get(key, 0) + 1

    for p in processes:
        score = 0.0
        weaknesses: List[Dict[str, Any]] = []

        def add_finding(
            rule_key: str,
            base_pts: float,
            severity: str,
            title: str,
            criterion: str,
            condition: str,
            cause: str,
            effect: str,
            recommendation: str,
        ) -> None:
            nonlocal score
            score += base_pts * weights.get(rule_key, 1.0)
            w = {
                "ruleKey": rule_key,
                "severity": severity,
                "title": title,
                "criterion": criterion,
                "condition": condition,
                "cause": cause,
                "effect": effect,
                "recommendation": recommendation,
            }
            weaknesses.append(w)
            findings.append(
                {
                    "id": f"{p['codigo']}-{rule_key}",
                    "codigo": p["codigo"],
                    "proveedor": p["proveedor"],
                    "rnc": p["rnc"],
                    "severity": severity,
                    "title": title,
                    "criterion": criterion,
                    "condition": condition,
                    "cause": cause,
                    "effect": effect,
                    "recommendation": recommendation,
                    "sourceUrl": p["sourceUrl"],
                    "contractUrl": p["contractUrl"],
                }
            )

        # 1. Non-PACC
        if not p["plannedPacc"]:
            justif = p["noPaccJustification"]
            weak_j = not justif or justif == "N/A" or len(justif) < 10
            add_finding(
                "PLANNING_PACC",
                18,
                "Alto" if weak_j else "Moderado",
                "Adquisición Ejecutada Fuera del Plan Anual (No PACC)",
                "Ley 340-06, Art. 32 / Decreto 416-23, Art. 28 (PACC)",
                f"Expediente {p['codigo']} declara adquisicion_planeada = 'No' (Justificación: '{justif or 'No especificada'}').",
                "Falta de programación oportuna en el PACC institucional.",
                "Debilita el control presupuestario preventivo.",
                "Documentar imprevisibilidad técnica y consolidar demanda anual en el PACC.",
            )

        # 2. Supplier RPE status or newly formed company
        sup_status = p["supplierStatus"]
        is_inactive = bool(sup_status) and sup_status.lower() != "activo"
        created_dt = parse_iso_date(p["supplierCreatedAt"])
        pub_dt = parse_iso_date(p["fechaPub"])
        days_old = (pub_dt - created_dt).days if created_dt and pub_dt else None
        is_new_co = days_old is not None and 0 <= days_old < 180
        if is_inactive or is_new_co:
            flags = []
            if is_inactive:
                flags.append(f"estado RPE '{sup_status}'")
            if is_new_co:
                flags.append(f"empresa constituida {days_old} días antes de la convocatoria")
            add_finding(
                "SUPPLIER_FORENSIC",
                26 if is_inactive else 18,
                "Crítico" if is_inactive else "Alto",
                "Alerta Forense en Registro de Proveedores (RPE / RNC)",
                "Ley 340-06, Art. 8 / Reglamento RPE / ISSAI 4000",
                f"Proveedor '{p['proveedor']}' (RNC {p['rnc']}) presenta: {', '.join(flags)}.",
                "Adjudicación con RPE inactivo o proveedor recién creado.",
                "Riesgo de inhabilidad legal o empresa de carpeta.",
                "Verificar vigencia RPE, beneficiario final y capacidad técnica antes de adjudicar.",
            )

        # 3. Splitting by RNC
        rnc = p["rnc"]
        key = (rnc, p["fechaPub"][:4], p["modalidad"])
        cap = THRESHOLDS_RD.get(p["modalidad"], 0.0)
        if cap > 0 and peer_counts.get(key, 0) >= 2 and peer_groups.get(key, 0.0) > cap:
            add_finding(
                "SPLITTING",
                28,
                "Crítico",
                "Indicio Real de Fraccionamiento / Concentración por RNC",
                "Ley 340-06, Art. 16 / Párrafo de Fraccionamiento",
                f"{peer_counts[key]} procesos en {p['fechaPub'][:4]} al mismo RNC {rnc} suman RD$ {peer_groups[key]:,.2f}, superando RD$ {cap:,.2f}.",
                "Segmentación de compras periódicas hacia un mismo proveedor.",
                "Elusión del procedimiento competitivo superior.",
                "Unificar adquisiciones recurrentes bajo licitación o comparación de precios.",
            )

        # 4. Over-budget / Exception
        over_budget = p["presupuesto"] > 0 and p["monto"] > p["presupuesto"] * 1.05
        is_exc = bool(p["exceptionType"]) and "ordinario" not in p["exceptionType"].lower()
        if over_budget or is_exc:
            reasons = []
            if over_budget:
                reasons.append(f"contratado (RD$ {p['monto']:,.2f}) > 5% sobre estimado (RD$ {p['presupuesto']:,.2f})")
            if is_exc:
                reasons.append(f"excepción '{p['exceptionType']}'")
            add_finding(
                "FORENSIC_AI",
                (22 if over_budget else 0) + (14 if is_exc else 0),
                "Crítico" if over_budget else "Moderado",
                "Alerta Económica / Uso de Excepción",
                "Ley 18-24 / ISSAI 4000 / NOBACI",
                f"Expediente {p['codigo']}: {'; '.join(reasons)}.",
                "Variación presupuestaria significativa o causal excepcional.",
                "Riesgo de sobreprecio o restricción de competencia.",
                "Auditar estudio de mercado previo y resolución motivada de excepción.",
            )

        risk_score = min(100, round(score))
        if risk_score >= 55 or any(w["severity"] == "Crítico" for w in weaknesses):
            risk_level = "Crítico"
        elif risk_score >= 28 or any(w["severity"] == "Alto" for w in weaknesses):
            risk_level = "Alto"
        elif risk_score > 0:
            risk_level = "Moderado"
        else:
            risk_level = "Bajo"

        audited.append({**p, "riskScore": risk_score, "riskLevel": risk_level, "weaknessesCount": len(weaknesses)})

    return audited, findings


def run_gemini_forensic_search(
    entity_name: str, audit_label: str, start_year: int, end_year: int, sample_procs: List[Dict[str, Any]]
) -> Tuple[str, List[Dict[str, str]], Optional[str]]:
    api_key = os.environ.get("GEMINI_API_KEY") or (st.secrets.get("GEMINI_API_KEY") if hasattr(st, "secrets") else None)
    if not api_key:
        return "", [], "GEMINI_API_KEY no configurada en entorno o st.secrets."
    if not HAS_GENAI:
        return "", [], "Paquete google-genai no instalado."

    try:
        client = genai.Client(api_key=api_key)
        prompt = (
            f"Realiza una investigación forense documentada y real sobre {entity_name} "
            f"(República Dominicana, periodo {start_year}-{end_year}) bajo el enfoque '{audit_label}'. "
            f"Muestra de expedientes DGCP extraídos: {json.dumps(sample_procs[:10], ensure_ascii=False)}. "
            "Busca informes reales de Cámara de Cuentas, Contraloría y resoluciones DGCP en la web sin inventar cifras ni códigos."
        )
        resp = client.models.generate_content(
            model="gemini-4-hydrogen",
            contents=prompt,
            config=genai_types.GenerateContentConfig(
                tools=[genai_types.Tool(google_search=genai_types.GoogleSearch())],
                system_instruction="Auditor forense gubernamental ISSAI 4000. Cita exclusivamente hechos verificables.",
            ),
        )
        text = (resp.text or "").strip()
        sources: List[Dict[str, str]] = []
        seen = set()
        candidates = getattr(resp, "candidates", None) or []
        if candidates:
            gm = getattr(candidates[0], "grounding_metadata", None)
            chunks = getattr(gm, "grounding_chunks", None) or []
            for ch in chunks:
                web = getattr(ch, "web", None)
                uri = getattr(web, "uri", None) if web else None
                title = getattr(web, "title", None) if web else None
                if uri and (uri.startswith("https://") or uri.startswith("http://")) and uri not in seen:
                    seen.add(uri)
                    sources.append({"title": str(title or uri), "uri": uri})
        return text, sources, None
    except Exception as exc:
        msg = str(exc)
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
            return "", [], "Cuota de Gemini API agotada temporalmente; los datos DGCP permanecen intactos."
        return "", [], msg


def build_zip_bytes(entity_name: str, audited: List[Dict[str, Any]], findings: List[Dict[str, Any]]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        df_p = pd.DataFrame(audited)
        df_f = pd.DataFrame(findings)
        zf.writestr("01_Matriz_Expedientes_DGCP.csv", "\ufeff" + df_p.to_csv(index=False))
        zf.writestr("02_Hallazgos_Formales_ISSAI.csv", "\ufeff" + df_f.to_csv(index=False))
        zf.writestr(
            "03_Dossier_Basa43.json",
            json.dumps(
                {
                    "entity": entity_name,
                    "generatedAt": datetime.utcnow().isoformat(),
                    "processes": audited,
                    "findings": findings,
                },
                ensure_ascii=False,
                indent=2,
            ),
        )
    return buf.getvalue()


def main() -> None:
    st.set_page_config(
        page_title="Basa43 Auditoría Forense — Streamlit Producción",
        page_icon="🛡️",
        layout="wide",
    )

    st.title("Basa43 — Auditoría Forense de Compras Públicas (Datos Reales DGCP)")
    st.caption(
        "Conexión en vivo a Datos Abiertos DGCP (INFOTEP UC 581 + 773 entidades públicas) · "
        "Marcos ISSAI / Ley 340-06 / NOBACI · Cero datos sintéticos."
    )

    with st.sidebar:
        st.header("Configuración de Auditoría")
        try:
            entities = fetch_dgcp_entities()
        except Exception as exc:
            st.error(f"Error consultando catálogo DGCP: {exc}")
            entities = [{"unitCode": 581, "name": "Instituto Nacional de formación Técnico Profesional", "acronym": "INFOTEP", "status": "ACTIVA"}]

        entity_labels = [
            f"[{e['unitCode']}] {e['acronym'] + ' - ' if e.get('acronym') else ''}{e['name']}"
            for e in entities
        ]
        default_idx = next((i for i, e in enumerate(entities) if e["unitCode"] == 581), 0)
        selected_label = st.selectbox("Entidad Pública (DGCP)", entity_labels, index=default_idx)
        selected_entity = entities[entity_labels.index(selected_label)]

        audit_keys = list(AUDIT_TYPES.keys())
        audit_type = st.selectbox(
            "Tipo de Auditoría",
            audit_keys,
            format_func=lambda k: AUDIT_TYPES[k]["name"],
        )

        col_y1, col_y2 = st.columns(2)
        with col_y1:
            start_year = st.number_input("Año Inicio", min_value=2006, max_value=2026, value=2024)
        with col_y2:
            end_year = st.number_input("Año Fin", min_value=2006, max_value=2026, value=2026)

        max_records = st.slider("Límite de expedientes DGCP", min_value=20, max_value=250, value=60, step=10)
        run_ai = st.checkbox("Ejecutar Investigación Web IA (Gemini + Google Search)", value=False)
        run_btn = st.button("Extraer DGCP Real y Auditar", type="primary", use_container_width=True)

    if run_btn or "audited_procs" not in st.session_state:
        with st.spinner(f"Extrayendo datos oficiales DGCP para {selected_entity['name']} (UC {selected_entity['unitCode']})..."):
            raw_procs, meta = investigate_dgcp(
                selected_entity["unitCode"], int(start_year), int(end_year), int(max_records)
            )
            audited, findings = evaluate_audit(raw_procs, audit_type)
            st.session_state["audited_procs"] = audited
            st.session_state["findings"] = findings
            st.session_state["meta"] = meta
            st.session_state["entity"] = selected_entity
            st.session_state["audit_label"] = AUDIT_TYPES[audit_type]["name"]

            if run_ai and audited:
                ai_text, ai_sources, ai_err = run_gemini_forensic_search(
                    selected_entity["name"], AUDIT_TYPES[audit_type]["name"], int(start_year), int(end_year), audited
                )
                st.session_state["ai_report"] = (ai_text, ai_sources, ai_err)
            else:
                st.session_state["ai_report"] = None

    audited = st.session_state.get("audited_procs", [])
    findings = st.session_state.get("findings", [])
    meta = st.session_state.get("meta", {})
    entity = st.session_state.get("entity", selected_entity)

    c1, c2, c3, c4 = st.columns(4)
    total_amt = sum(p["monto"] for p in audited)
    crit_high = sum(1 for p in audited if p["riskLevel"] in {"Crítico", "Alto"})
    c1.metric("Expedientes Reales DGCP", len(audited))
    c2.metric("Monto Contratado/Estimado", f"RD$ {total_amt:,.2f}")
    c3.metric("Riesgo Crítico / Alto", crit_high)
    c4.metric("Hallazgos Formales ISSAI", len(findings))

    if meta:
        st.info(
            f"Entidad: **{entity['name']} (UC {entity['unitCode']})** · Contratos cruzados: {meta.get('matchedContracts', 0)} · "
            f"Proveedores RPE enriquecidos: {meta.get('enrichedSuppliers', 0)} · "
            f"Años reales en muestra: {', '.join(map(str, meta.get('yearsFound', []))) or 'N/A'}"
        )

    tab_matrix, tab_findings, tab_ai, tab_export = st.tabs(
        ["Matriz de Expedientes", "Hallazgos Formales", "Investigación Web IA", "Exportar Dossier ZIP"]
    )

    with tab_matrix:
        if not audited:
            st.warning("No se encontraron expedientes DGCP en el rango de años seleccionado.")
        else:
            df = pd.DataFrame(audited)
            st.dataframe(
                df[
                    [
                        "codigo",
                        "fechaPub",
                        "modalidad",
                        "proveedor",
                        "rnc",
                        "supplierStatus",
                        "monto",
                        "riskScore",
                        "riskLevel",
                        "sourceUrl",
                        "contractUrl",
                    ]
                ],
                use_container_width=True,
                column_config={
                    "monto": st.column_config.NumberColumn("Monto (RD$)", format="RD$ %.2f"),
                    "sourceUrl": st.column_config.LinkColumn("Portal DGCP", display_text="Ver Proceso"),
                    "contractUrl": st.column_config.LinkColumn("Contrato", display_text="Ver Contrato"),
                },
            )
            st.subheader("Distribución por Nivel de Riesgo")
            st.bar_chart(df["riskLevel"].value_counts())

    with tab_findings:
        if not findings:
            st.success("Sin hallazgos técnicos detectados en esta muestra bajo las reglas seleccionadas.")
        else:
            for f in findings[:60]:
                with st.expander(f"[{f['severity']}] {f['title']} · {f['codigo']} ({f['proveedor']})"):
                    st.write(f"**Condición:** {f['condition']}")
                    st.write(f"**Criterio Normativo:** {f['criterion']}")
                    st.write(f"**Causa:** {f['cause']}")
                    st.write(f"**Efecto:** {f['effect']}")
                    st.write(f"**Recomendación:** {f['recommendation']}")
                    if f["sourceUrl"]:
                        st.markdown(f"[Abrir expediente oficial DGCP]({f['sourceUrl']})")

    with tab_ai:
        ai_res = st.session_state.get("ai_report")
        if not ai_res:
            st.info("Active la casilla 'Ejecutar Investigación Web IA' en la barra lateral para consultar fuentes externas con Google Search.")
        else:
            ai_text, ai_sources, ai_err = ai_res
            if ai_err:
                st.warning(ai_err)
            if ai_text:
                st.markdown(ai_text)
            if ai_sources:
                st.subheader("Fuentes Verificadas")
                for src in ai_sources:
                    st.markdown(f"- [{src['title']}]({src['uri']})")

    with tab_export:
        if audited:
            zip_bytes = build_zip_bytes(entity["name"], audited, findings)
            st.download_button(
                label="Descargar Dossier Completo (.ZIP)",
                data=zip_bytes,
                file_name=f"Basa43_Streamlit_{entity['unitCode']}_{start_year}-{end_year}.zip",
                mime="application/zip",
                type="primary",
            )


if __name__ == "__main__":
    main()
