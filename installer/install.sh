#!/bin/bash
# Agent Remote 安装入口。用法见 README.md；实际步骤在 install.mjs。
set -u
cd "$(dirname "$0")" || exit 1
# 终端或系统语言是中文就用中文，其他用英文；与 install.mjs 一致
LANG_NOW="${AR_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
for a in "$@"; do case "$a" in --lang=*) LANG_NOW="${a#--lang=}"; AR_LANG="$LANG_NOW";; esac; done
if [ -z "${AR_LANG:-}" ] && defaults read -g AppleLanguages 2>/dev/null | sed -n 2p | grep -q '^ *"\{0,1\}zh'; then LANG_NOW=zh; fi
say() { case "$LANG_NOW" in zh*) echo "✗ $1";; *) echo "✗ $2";; esac; }
[ "$(uname)" = Darwin ] || { say "只支持 Mac" "Agent Remote only runs on a Mac"; exit 1; }
# agent 的终端可能没有完整 PATH，补上常见安装位置
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.claude/local"
NODE="$(command -v node)" || { say "没有找到 Node。请先安装 24 或更高版本：brew install node" "Node isn’t installed. You need version 24 or newer: brew install node"; exit 1; }
[ "$("$NODE" -p 'Number(process.versions.node.split(".")[0])>=24')" = true ] || {
 say "Node 版本过低（$("$NODE" -v)），需要 24 或更高：brew upgrade node" "Node $("$NODE" -v) is too old. You need version 24 or newer: brew upgrade node"; exit 1; }
AR_NODE="$NODE" exec "$NODE" install.mjs "$@"
