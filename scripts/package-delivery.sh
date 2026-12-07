#!/usr/bin/env bash
# WP-4.6 (remediación V3): paquete de entrega reproducible desde git.
#
# Usa `git archive`, así que SOLO incluye archivos versionados: nunca .env,
# .env.keys, node_modules, dist ni archivos sueltos del directorio de trabajo
# (la entrega V3 incluyó material que no estaba en la rama).
#
# Uso: scripts/package-delivery.sh [ref] [directorio-salida]
#   ref               rama, tag o commit (por defecto: HEAD)
#   directorio-salida por defecto: ./entregas
set -euo pipefail

REF="${1:-HEAD}"
OUT_DIR="${2:-entregas}"

cd "$(git rev-parse --show-toplevel)"

if ! git rev-parse --verify --quiet "${REF}^{commit}" >/dev/null; then
  echo "Referencia inválida: ${REF}" >&2
  exit 1
fi

if [ "${REF}" = "HEAD" ] && [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "AVISO: hay cambios sin commit; el paquete contiene solo lo commiteado en HEAD." >&2
fi

COMMIT="$(git rev-parse --short=12 "${REF}^{commit}")"
FECHA="$(git log -1 --format=%cd --date=format:%Y%m%d "${REF}")"
NOMBRE="dashCamPAYAPI-${FECHA}-${COMMIT}"
mkdir -p "${OUT_DIR}"
ARCHIVO="${OUT_DIR}/${NOMBRE}.tar.gz"

git archive --format=tar.gz --prefix="${NOMBRE}/" -o "${ARCHIVO}" "${REF}"

# Defensa adicional: abortar si algún archivo sensible quedó versionado.
if tar -tzf "${ARCHIVO}" | grep -E '/\.env(\.keys)?$|/\.env\.(local|production|prod)$|\.pem$|\.p12$|\.jks$|\.keystore$' ; then
  rm -f "${ARCHIVO}"
  echo "ERROR: el paquete contenía archivos sensibles (listados arriba); se eliminó." >&2
  exit 1
fi

( cd "${OUT_DIR}" && shasum -a 256 "${NOMBRE}.tar.gz" > "${NOMBRE}.tar.gz.sha256" )

{
  echo "ref:    ${REF}"
  echo "commit: $(git rev-parse "${REF}^{commit}")"
  echo "fecha:  $(git log -1 --format=%cI "${REF}")"
  echo "rama:   $(git rev-parse --abbrev-ref "${REF}" 2>/dev/null || echo '-')"
} > "${OUT_DIR}/${NOMBRE}.manifest.txt"

echo "Paquete: ${ARCHIVO}"
echo "SHA-256: $(cut -d' ' -f1 "${OUT_DIR}/${NOMBRE}.tar.gz.sha256")"
