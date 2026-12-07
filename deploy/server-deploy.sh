#!/usr/bin/env bash
# ==============================================================================
# Arkeva Server Deploy Script (deploy/server-deploy.sh)
# ------------------------------------------------------------------------------
# استقرار امن و خودکار سرویس‌های arkeva-api، arkeva-frontend و arkeva-landing
# همراه با پیش‌بررسی، اجرای migration، بررسی سلامت واقعی و بازگشت خودکار (Rollback).
#
# نمونه اجرا روی سرور:
#   /opt/arkeva/repo/deploy/server-deploy.sh
#   /opt/arkeva/repo/deploy/server-deploy.sh --tag <commit-sha>
#   /opt/arkeva/repo/deploy/server-deploy.sh --only api
#   /opt/arkeva/repo/deploy/server-deploy.sh --keep-previous
#   /opt/arkeva/repo/deploy/server-deploy.sh --rollback
# ==============================================================================

set -Eeuo pipefail
umask 027

# --- پیکربندی پیش‌فرض (قابل تغییر با متغیر محیطی) ---
REGISTRY="${REGISTRY:-ghcr.io/milad305}"
TAG="${TAG:-latest}"
REPO_DIR="${REPO_DIR:-/opt/arkeva/repo}"
GIT_USER="${GIT_USER:-arkeva}"
DOCKER_NETWORK="${DOCKER_NETWORK:-arkeva-net}"
ENV_FILE="${ENV_FILE:-/opt/arkeva/repo/backend/.env.production}"
BACKEND_STORAGE_DIR="${BACKEND_STORAGE_DIR:-/opt/arkeva/backend-storage}"
BACKEND_APP_ROLE="${BACKEND_APP_ROLE:-api}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-60}"
LOG_DIR="${LOG_DIR:-/opt/arkeva/logs}"
LOCK_FILE="${LOCK_FILE:-/tmp/arkeva-deploy.lock}"

# --- فلگ‌های اجرا ---
SERVICES=("api" "frontend" "landing")
SKIP_GIT=0
SKIP_PULL=0
SKIP_MIGRATE=0
KEEP_PREVIOUS=0
NO_PRUNE=0
DRY_RUN=0
DO_ROLLBACK=0

START_TS="$(date +%s)"
UPDATED_CONTAINERS=()

# --- رنگ و چاپ خوانا ---
if [[ -t 1 ]]; then
  C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
  C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_CYAN=$'\033[36m'
else
  C_RESET=''; C_BOLD=''; C_DIM=''; C_RED=''; C_GREEN=''; C_YELLOW=''; C_CYAN=''
fi

ts()   { date '+%Y-%m-%d %H:%M:%S'; }
step() { printf '\n%s[%s] ==> %s%s\n' "${C_BOLD}${C_CYAN}" "$(ts)" "$*" "$C_RESET"; }
info() { printf '%s[%s] [INFO]%s %s\n' "$C_DIM" "$(ts)" "$C_RESET" "$*"; }
ok()   { printf '%s[%s] [ OK ]%s %s\n' "$C_GREEN" "$(ts)" "$C_RESET" "$*"; }
warn() { printf '%s[%s] [WARN]%s %s\n' "$C_YELLOW" "$(ts)" "$C_RESET" "$*" >&2; }
err()  { printf '%s[%s] [ERR ]%s %s\n' "$C_RED" "$(ts)" "$C_RESET" "$*" >&2; }
die()  { err "$*"; exit 1; }

usage() {
  cat <<'EOF'
Usage: server-deploy.sh [OPTIONS]

Options:
  -t, --tag <tag>        Image tag to deploy (default: latest; can be a commit SHA)
  -o, --only <list>      Deploy only specific services: api,frontend,landing
      --skip-git         Skip `git pull`
      --skip-pull        Skip `docker pull`
      --skip-migrate     Skip database migration
      --keep-previous    Keep `*-previous` containers after deploy for quick rollback
      --no-prune         Do not prune dangling Docker images after deploy
      --rollback         Restore `*-previous` containers for selected services
      --dry-run          Print planned actions without executing changes
  -h, --help             Show this help message
EOF
}

# --- پارس آرگومان‌ها ---
while [[ $# -gt 0 ]]; do
  case "$1" in
    -t|--tag)           [[ $# -ge 2 ]] || die "مقدار --tag مشخص نشده است"; TAG="$2"; shift 2 ;;
    -o|--only)
      [[ $# -ge 2 ]] || die "مقدار --only مشخص نشده است"
      IFS=',' read -r -a SERVICES <<< "$2"
      shift 2
      ;;
    --skip-git)         SKIP_GIT=1; shift ;;
    --skip-pull)        SKIP_PULL=1; shift ;;
    --skip-migrate)     SKIP_MIGRATE=1; shift ;;
    --keep-previous)    KEEP_PREVIOUS=1; shift ;;
    --no-prune)         NO_PRUNE=1; shift ;;
    --rollback)         DO_ROLLBACK=1; shift ;;
    --dry-run)          DRY_RUN=1; shift ;;
    -h|--help)          usage; exit 0 ;;
    *)                  die "گزینهٔ ناشناخته: $1 (برای راهنما از --help استفاده کنید)" ;;
  esac
done

for svc in "${SERVICES[@]}"; do
  case "$svc" in
    api|frontend|landing) ;;
    *) die "سرویس نامعتبر در --only: '$svc' (مقادیر مجاز: api, frontend, landing)" ;;
  esac
done

has_service() {
  local target="$1" s
  for s in "${SERVICES[@]}"; do [[ "$s" == "$target" ]] && return 0; done
  return 1
}

container_name() {
  case "$1" in
    api)      echo "arkeva-api" ;;
    frontend) echo "arkeva-frontend" ;;
    landing)  echo "arkeva-landing" ;;
  esac
}

image_name() {
  case "$1" in
    api)      echo "${REGISTRY}/arkeva-backend:${TAG}" ;;
    frontend) echo "${REGISTRY}/arkeva-frontend:${TAG}" ;;
    landing)  echo "${REGISTRY}/arkeva-landing:${TAG}" ;;
  esac
}

container_exists() { docker container inspect "$1" >/dev/null 2>&1; }
container_running() { [[ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null || echo false)" == "true" ]]; }

# --- راه‌اندازی لاگ و قفل هم‌زمانی ---
setup_logging() {
  [[ "$DRY_RUN" -eq 1 ]] && return 0
  local dir="$LOG_DIR"
  if ! mkdir -p "$dir" 2>/dev/null || [[ ! -w "$dir" ]]; then
    dir="/tmp"
  fi
  LOG_FILE="${dir}/arkeva-deploy-$(date +%Y%m%d-%H%M%S).log"
  exec > >(tee -a "$LOG_FILE") 2>&1
  info "لاگ این استقرار ذخیره می‌شود در: $LOG_FILE"
}

acquire_lock() {
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$LOCK_FILE"
    flock -n 9 || die "یک فرآیند استقرار دیگر هم‌اکنون در حال اجرا است ($LOCK_FILE)."
  fi
}

# --- پیش‌بررسی‌های محیطی ---
preflight() {
  step "پیش‌بررسی محیط سرور"
  for cmd in docker git curl; do
    command -v "$cmd" >/dev/null 2>&1 || die "ابزار '$cmd' روی سرور نصب نیست."
  done
  docker info >/dev/null 2>&1 || die "دسترسی به Docker daemon برقرار نیست (آیا کاربر عضو گروه docker یا root است؟)."

  if ! docker network inspect "$DOCKER_NETWORK" >/dev/null 2>&1; then
    die "شبکهٔ داکر '$DOCKER_NETWORK' یافت نشد."
  fi

  if [[ "$DO_ROLLBACK" -eq 0 ]]; then
    if [[ "$SKIP_GIT" -eq 0 && ! -d "$REPO_DIR/.git" ]]; then
      die "مخزن گیت در '$REPO_DIR' یافت نشد."
    fi
    if has_service api; then
      [[ -f "$ENV_FILE" ]] || die "فایل محیطی بک‌اند یافت نشد: $ENV_FILE"
      [[ -d "$BACKEND_STORAGE_DIR" ]] || die "پوشهٔ ذخیره‌سازی بک‌اند یافت نشد: $BACKEND_STORAGE_DIR"
    fi
  fi

  local avail_mb
  avail_mb="$(df -Pm /var/lib/docker 2>/dev/null | awk 'NR==2 {print $4}' || echo 0)"
  if [[ "$avail_mb" =~ ^[0-9]+$ && "$avail_mb" -gt 0 && "$avail_mb" -lt 1024 ]]; then
    warn "فضای خالی دیسک Docker کم است (${avail_mb}MB). پیشنهاد می‌شود ایمیج‌های قدیمی پاک‌سازی شوند."
  fi
  ok "پیش‌بررسی با موفقیت انجام شد (TAG=${TAG} | Services=${SERVICES[*]})."
}

# --- ۱. به‌روزرسانی Git ---
update_git() {
  [[ "$SKIP_GIT" -eq 1 ]] && { info "مرحلهٔ git pull بنا به درخواست رد شد."; return 0; }
  step "دریافت آخرین تغییرات Git ($REPO_DIR)"

  local git_cmd=(git -C "$REPO_DIR")
  if [[ "$(id -u)" -eq 0 ]] && id -u "$GIT_USER" >/dev/null 2>&1; then
    git_cmd=(sudo -u "$GIT_USER" git -C "$REPO_DIR")
  fi

  local before_sha after_sha
  before_sha="$("${git_cmd[@]}" rev-parse --short HEAD 2>/dev/null || echo 'unknown')"

  if [[ "$DRY_RUN" -eq 1 ]]; then
    info "[dry-run] ${git_cmd[*]} pull --ff-only"
    return 0
  fi

  "${git_cmd[@]}" pull --ff-only
  after_sha="$("${git_cmd[@]}" rev-parse --short HEAD 2>/dev/null || echo 'unknown')"

  if [[ "$before_sha" != "$after_sha" ]]; then
    ok "کد مخزن به‌روز شد: ${before_sha} -> ${after_sha}"
    "${git_cmd[@]}" log --oneline "${before_sha}..${after_sha}" | sed 's/^/    /'
  else
    ok "مخزن از قبل روی آخرین نسخه بود (${after_sha})."
  fi
}

# --- ۲. دریافت ایمیج‌ها ---
pull_images() {
  [[ "$SKIP_PULL" -eq 1 ]] && { info "مرحلهٔ docker pull بنا به درخواست رد شد."; return 0; }
  step "دریافت ایمیج‌های جدید (tag: $TAG)"

  local svc img old_id new_id
  for svc in "${SERVICES[@]}"; do
    img="$(image_name "$svc")"
    if [[ "$DRY_RUN" -eq 1 ]]; then
      info "[dry-run] docker pull $img"
      continue
    fi
    old_id="$(docker image inspect -f '{{.Id}}' "$img" 2>/dev/null || echo 'none')"
    info "در حال دریافت $img ..."
    docker pull "$img"
    new_id="$(docker image inspect -f '{{.Id}}' "$img" 2>/dev/null || echo 'none')"
    if [[ "$old_id" == "$new_id" ]]; then
      info "ایمیج $svc تغییری نداشته است (${new_id:0:19})."
    else
      ok "ایمیج جدید $svc دریافت شد (${new_id:0:19})."
    fi
  done
}

# --- ۳. اجرای Migration دیتابیس ---
run_migrations() {
  if ! has_service api; then return 0; fi
  [[ "$SKIP_MIGRATE" -eq 1 ]] && { info "مرحلهٔ migration بنا به درخواست رد شد."; return 0; }

  local img
  img="$(image_name api)"
  step "اجرای Migration دیتابیس"

  if [[ "$DRY_RUN" -eq 1 ]]; then
    info "[dry-run] docker run --rm --network $DOCKER_NETWORK --env-file $ENV_FILE --entrypoint node $img dist/main.js migrate"
    return 0
  fi

  docker run --rm \
    --name "arkeva-migrate-$(date +%s)" \
    --network "$DOCKER_NETWORK" \
    --env-file "$ENV_FILE" \
    --entrypoint node \
    "$img" \
    dist/main.js migrate

  ok "Migration دیتابیس با موفقیت انجام شد."
}

# --- دستور اجرای هر کانتینر (دقیقاً مطابق تنظیمات سرور + چرخش لاگ) ---
start_container() {
  local svc="$1"
  local img
  img="$(image_name "$svc")"

  case "$svc" in
    api)
      docker run -d \
        --name arkeva-api \
        --restart unless-stopped \
        --network "$DOCKER_NETWORK" \
        --memory=384m \
        --memory-swap=512m \
        --pids-limit=128 \
        --stop-timeout=15 \
        --log-driver json-file \
        --log-opt max-size=10m \
        --log-opt max-file=5 \
        -p 127.0.0.1:3000:3000 \
        --env-file "$ENV_FILE" \
        -e "APP_ROLE=${BACKEND_APP_ROLE}" \
        -v "${BACKEND_STORAGE_DIR}:/opt/arkeva/backend-storage" \
        "$img" >/dev/null
      ;;
    frontend)
      docker run -d \
        --name arkeva-frontend \
        --restart unless-stopped \
        --network "$DOCKER_NETWORK" \
        --memory=96m \
        --memory-swap=128m \
        --pids-limit=64 \
        --stop-timeout=15 \
        --log-driver json-file \
        --log-opt max-size=10m \
        --log-opt max-file=3 \
        -p 127.0.0.1:8080:80 \
        "$img" >/dev/null
      ;;
    landing)
      docker run -d \
        --name arkeva-landing \
        --restart unless-stopped \
        --network "$DOCKER_NETWORK" \
        --memory=64m \
        --memory-swap=96m \
        --pids-limit=64 \
        --stop-timeout=15 \
        --log-driver json-file \
        --log-opt max-size=10m \
        --log-opt max-file=3 \
        -p 127.0.0.1:8081:80 \
        "$img" >/dev/null
      ;;
  esac
}

# --- بررسی سلامت واقعی هر سرویس ---
check_health_once() {
  local svc="$1" body
  case "$svc" in
    api)
      body="$(curl -fsS --max-time 3 http://127.0.0.1:3000/ready 2>/dev/null)" || return 1
      [[ "$body" == *'"ready"'* ]] || return 1
      if [[ "$body" =~ \"deadLetters\":([0-9]+) && "${BASH_REMATCH[1]}" -gt 0 ]]; then
        warn "تعداد کارهای ناموفق صف (deadLetters): ${BASH_REMATCH[1]}"
      fi
      return 0
      ;;
    frontend)
      body="$(curl -fsS --max-time 3 http://127.0.0.1:8080/ 2>/dev/null)" || return 1
      [[ "$body" == *'<div id="root">'* ]] || return 1
      return 0
      ;;
    landing)
      body="$(curl -fsS --max-time 3 http://127.0.0.1:8081/ 2>/dev/null)" || return 1
      [[ "$body" == *"<html"* || "$body" == *"<!doctype"* || "$body" == *"<!DOCTYPE"* ]] || return 1
      return 0
      ;;
  esac
}

wait_for_healthy() {
  local svc="$1" name="$2"
  local elapsed=0 interval=2

  info "در انتظار آماده شدن $name (حداکثر ${HEALTH_TIMEOUT} ثانیه)..."
  while (( elapsed < HEALTH_TIMEOUT )); do
    if ! container_running "$name"; then
      err "کانتینر $name متوقف شد یا کرش کرد!"
      return 1
    fi
    if check_health_once "$svc"; then
      ok "سرویس $name سالم و آماده پاسخ‌گویی است (${elapsed}s)."
      return 0
    fi
    sleep "$interval"
    elapsed=$((elapsed + interval))
  done

  err "سرویس $name پس از ${HEALTH_TIMEOUT} ثانیه آماده نشد."
  return 1
}

# --- بازگشت خودکار یک سرویس به کانتینر قبلی ---
rollback_service() {
  local svc="$1"
  local name prev
  name="$(container_name "$svc")"
  prev="${name}-previous"

  if ! container_exists "$prev"; then
    err "کانتینر قبلی '$prev' برای بازگشت وجود ندارد."
    return 1
  fi

  warn "در حال بازگرداندن $name به نسخهٔ قبلی ($prev)..."
  if container_exists "$name"; then
    docker rm -f "$name" >/dev/null 2>&1 || true
  fi
  docker rename "$prev" "$name"
  docker start "$name" >/dev/null

  if wait_for_healthy "$svc" "$name"; then
    ok "بازگشت $name به نسخهٔ قبلی با موفقیت انجام شد."
    return 0
  else
    err "نسخهٔ قبلی $name نیز سالم بالا نیامد! بررسی دستی فوری لازم است."
    return 1
  fi
}

# --- ۴. استقرار ایمن یک سرویس با Rollback خودکار ---
deploy_service() {
  local svc="$1"
  local name prev has_prev=0
  name="$(container_name "$svc")"
  prev="${name}-previous"

  step "به‌روزرسانی سرویس $name"

  if [[ "$DRY_RUN" -eq 1 ]]; then
    info "[dry-run] stop/rename $name -> $prev | start $(image_name "$svc") | verify health"
    return 0
  fi

  if container_exists "$prev"; then
    warn "کانتینر جاماندهٔ '$prev' از استقرار قبلی حذف می‌شود."
    docker rm -f "$prev" >/dev/null
  fi

  if container_exists "$name"; then
    info "توقف کانتینر فعلی $name ..."
    docker stop "$name" >/dev/null || true
    docker rename "$name" "$prev"
    has_prev=1
  else
    info "کانتینر قبلی به نام $name وجود نداشت؛ اجرای تازه انجام می‌شود."
  fi

  info "راه‌اندازی نسخهٔ جدید $name ..."
  if ! start_container "$svc" || ! wait_for_healthy "$svc" "$name"; then
    err "استقرار $name ناموفق بود! آخرین ۸۰ خط لاگ:"
    docker logs --tail 80 "$name" 2>&1 || true
    if [[ "$has_prev" -eq 1 ]]; then
      rollback_service "$svc" || true
    fi
    die "استقرار به دلیل خطا در $name متوقف شد."
  fi

  if [[ "$has_prev" -eq 1 ]]; then
    UPDATED_CONTAINERS+=("$prev")
  fi
}

# --- حالت بازگشت دستی (--rollback) ---
run_manual_rollback() {
  step "بازگشت دستی به کانتینرهای قبلی (${SERVICES[*]})"
  local svc
  for svc in "${SERVICES[@]}"; do
    if [[ "$DRY_RUN" -eq 1 ]]; then
      info "[dry-run] rollback $(container_name "$svc")"
    else
      rollback_service "$svc"
    fi
  done
}

# --- ۵. پاک‌سازی و گزارش نهایی ---
cleanup_and_report() {
  [[ "$DRY_RUN" -eq 1 ]] && { ok "[dry-run] تمام مراحل بدون تغییر واقعی بررسی شدند."; return 0; }

  step "پاک‌سازی و گزارش وضعیت نهایی"

  if [[ "$KEEP_PREVIOUS" -eq 1 ]]; then
    info "کانتینرهای *-previous بنا به فلگ --keep-previous حفظ شدند."
  elif [[ "${#UPDATED_CONTAINERS[@]}" -gt 0 ]]; then
    local prev
    for prev in "${UPDATED_CONTAINERS[@]}"; do
      if container_exists "$prev"; then
        docker rm "$prev" >/dev/null
        info "حذف کانتینر قبلی: $prev"
      fi
    done
  fi

  if [[ "$NO_PRUNE" -eq 0 ]]; then
    info "پاک‌سازی ایمیج‌های بی‌استفاده (dangling)..."
    docker image prune -f >/dev/null || true
  fi

  if container_exists "arkeva-worker" && has_service api; then
    warn "کانتینر 'arkeva-worker' در سرور دیده شد اما در این اسکریپت آپدیت نشده است."
  fi

  printf '\n%s--- وضعیت کانتینرهای Arkeva ---%s\n' "$C_BOLD" "$C_RESET"
  docker ps -a --filter name=arkeva --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}\t{{.Ports}}'

  printf '\n%s--- مصرف منابع لحظه‌ای ---%s\n' "$C_BOLD" "$C_RESET"
  local running_ids=()
  mapfile -t running_ids < <(docker ps --filter name=arkeva -q)
  if [[ "${#running_ids[@]}" -gt 0 ]]; then
    docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.PIDs}}' \
      "${running_ids[@]}" 2>/dev/null || true
  fi

  local duration=$(( $(date +%s) - START_TS ))
  ok "استقرار با موفقیت کامل شد (نسخه: ${TAG} | مدت زمان: ${duration} ثانیه)."
}

# --- اجرای اصلی ---
main() {
  acquire_lock
  setup_logging
  preflight

  if [[ "$DO_ROLLBACK" -eq 1 ]]; then
    run_manual_rollback
    cleanup_and_report
    exit 0
  fi

  update_git
  pull_images
  run_migrations

  local svc
  for svc in "${SERVICES[@]}"; do
    deploy_service "$svc"
  done

  cleanup_and_report
}

main
