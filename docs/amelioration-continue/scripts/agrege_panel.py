#!/usr/bin/env python3
"""Agrège les rapports du panel de testeurs virtuels.

Lit panel-tests/rapport-P*.jsonl, déduplique par classe de défaut, compte par
gravité/catégorie, écrit rapport-synthese.md et alimente backlog.json avec les
nouveaux défauts (FAIL de gravité Critique/Elevée/Moyenne). Aucune donnée de
course n'est inventée : seules les mesures relevées par les personas sont lues.
"""
import json
import re
import glob
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PANEL = ROOT / "panel-tests"
BACKLOG = ROOT / "backlog.json"
VERDICTS = {"PASS", "FAIL", "BLOQUE"}
GRAVITES = ["Critique", "Elevee", "Moyenne", "Faible"]
# Les personas n'utilisent pas toutes le meme vocabulaire : normaliser.
VERDICT_MAP = {
    "PASS": "PASS", "OK": "PASS", "CONFORME": "PASS", "REUSSI": "PASS", "SUCCESS": "PASS",
    "FAIL": "FAIL", "ECHEC": "FAIL", "NOK": "FAIL", "PARTIEL": "FAIL",
    "BLOQUE": "BLOQUE", "BLOQUÉ": "BLOQUE", "BLOCKED": "BLOQUE", "SKIP": "BLOQUE",
}
GRAVITE_MAP = {"ÉLEVÉE": "Elevee", "ELEVEE": "Elevee", "ÉLEVÉ": "Elevee",
               "CRITIQUE": "Critique", "MOYENNE": "Moyenne", "FAIBLE": "Faible", "AUCUNE": "Faible"}


def verdict_de(row):
    """None = ligne methodologique, a ne pas compter comme un test."""
    value = str(row.get("verdict", "")).strip().upper()
    return VERDICT_MAP.get(value)


def gravite_de(row):
    value = str(row.get("gravite", row.get("gravité", "Moyenne"))).strip().upper()
    return GRAVITE_MAP.get(value, value.title() if value else "Moyenne")


def lire():
    etapes = []
    for path in sorted(PANEL.glob("rapport-P*.jsonl")):
        persona = path.stem.replace("rapport-", "")
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            row["persona"] = persona
            verdict = verdict_de(row)
            if verdict is None:
                continue  # ligne de methode / d'environnement, pas un test
            row["verdict"] = verdict
            row["gravite"] = gravite_de(row)
            etapes.append(row)
    return etapes


def classe(row):
    """Regroupe par classe de cause racine, pas par symptôme."""
    text = " ".join(str(row.get(k, "")) for k in
                    ("action", "attendu", "observe", "affiche", "objet", "categorie", "classe")).lower()
    if row.get("classe"):
        return str(row["classe"])
    if any(word in text for word in ("console", "erreur js", "__errs")):
        return "Console / exception"
    if any(word in text for word in ("accessib", "aria", "clavier", "contraste", "focus")):
        return "Accessibilité"
    if any(word in text for word in ("scrollwidth", "débord", "debord", "overflow", "px", "hauteur")):
        return "Mise en page / mobile"
    if any(word in text for word in ("publié", "publiee", "estimation", "reconstit", "invent")):
        return "Honnêteté des données"
    if any(word in text for word in ("stats", "taux", "écart", "rang", "cibles", "tir")):
        return "Données affichées"
    return str(row.get("categorie", "Divers"))


def main():
    etapes = lire()
    by_verdict = Counter(row["verdict"] for row in etapes)
    by_gravite = Counter(gravite_de(row) for row in etapes if row["verdict"] != "PASS")
    by_persona = defaultdict(Counter)
    for row in etapes:
        by_persona[row["persona"]][row["verdict"]] += 1
    problemes = [row for row in etapes if row["verdict"] != "PASS"]
    classes = defaultdict(list)
    for row in problemes:
        classes[classe(row)].append(row)

    lignes = [
        "# Synthèse du panel de testeurs virtuels",
        "",
        f"Généré automatiquement par `scripts/agrege_panel.py` depuis {len(etapes)} étapes relevées.",
        "",
        "## Bilan",
        "",
        f"- PASS : {by_verdict['PASS']} · FAIL : {by_verdict['FAIL']} · BLOQUE : {by_verdict['BLOQUE']}",
        f"- Gravité des anomalies : " + ", ".join(f"{g} {by_gravite[g]}" for g in GRAVITES if by_gravite[g]) or "- Gravité des anomalies : aucune",
        f"- Classes de défaut : {len(classes)}",
        "",
        "## Par persona",
        "",
        "| Persona | PASS | FAIL | BLOQUE |",
        "| --- | --- | --- | --- |",
    ]
    for persona in sorted(by_persona):
        c = by_persona[persona]
        lignes.append(f"| {persona} | {c['PASS']} | {c['FAIL']} | {c['BLOQUE']} |")
    lignes += ["", "## Classes de défaut (cause racine)", ""]
    if classes:
        for name, rows in sorted(classes.items(), key=lambda kv: -len(kv[1])):
            grav = Counter(gravite_de(r) for r in rows)
            lignes.append(f"### {name} ({len(rows)} étapes)")
            lignes.append("")
            lignes.append("Gravités : " + ", ".join(f"{g} {grav[g]}" for g in GRAVITES if grav[g]))
            lignes.append("")
            for row in rows[:6]:
                lignes.append(
                    f"- {row['persona']} · {row.get('etape', '?')} · {row['verdict']} · "
                    f"{str(row.get('action', ''))[:90]} · attendu « {str(row.get('attendu', ''))[:70]} » · "
                    f"observé « {str(row.get('observe', ''))[:70]} »"
                )
            lignes.append("")
    else:
        lignes.append("Aucune anomalie relevée.")
        lignes.append("")

    # Alimentation du backlog, en dédupliquant par titre normalisé.
    backlog = json.loads(BACKLOG.read_text(encoding="utf-8"))
    existants = {re.sub(r"[^a-z0-9]", "", i["titre"].lower()) for i in backlog["items"]}
    numero = max([int(re.sub(r"\D", "", i["id"]) or 0) for i in backlog["items"]] + [9]) + 1
    ajoutes = 0
    for name, rows in sorted(classes.items(), key=lambda kv: -len(kv[1])):
        for row in rows:
            if row["verdict"] != "FAIL":
                continue
            grav = gravite_de(row)
            if grav not in ("Critique", "Elevee", "Moyenne"):
                continue
            titre = f"{name} : {str(row.get('action', ''))[:70]}"
            cle = re.sub(r"[^a-z0-9]", "", titre.lower())
            if cle in existants:
                continue
            existants.add(cle)
            backlog["items"].append({
                "id": f"B{numero:02d}", "titre": titre, "classe": name,
                "gravite": grav, "source_persona": row["persona"], "statut": "ouvert",
                "critere": (str(row.get("attendu", "")) or str(row.get("affiche", "")))[:160],
            })
            numero += 1
            ajoutes += 1
    BACKLOG.write_text(json.dumps(backlog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lignes += ["", f"Backlog : {ajoutes} nouvel(s) item(s) ajouté(s), {len(backlog['items'])} au total.", ""]
    (PANEL / "rapport-synthese.md").write_text("\n".join(lignes), encoding="utf-8")
    print(f"etapes={len(etapes)} PASS={by_verdict['PASS']} FAIL={by_verdict['FAIL']} "
          f"BLOQUE={by_verdict['BLOQUE']} classes={len(classes)} backlog+={ajoutes}")


if __name__ == "__main__":
    main()
