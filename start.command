#!/usr/bin/env bash
cd "$(dirname "$0")"
./start.sh "$@"
status=$?
echo
echo "服务已退出（代码 $status）。按任意键关闭窗口。"
read -n 1 -s
exit $status
