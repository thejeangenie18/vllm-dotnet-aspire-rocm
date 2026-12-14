#!/usr/bin/env bash
# Servers run in the foreground; stop each in its own terminal.

set -euo pipefail

echo "Press Ctrl+C in each terminal running 'scripts/start-vllm.sh'."
echo "To stop Aspire, press Ctrl+C in the terminal running 'aspire run'."
