#!/bin/bash

# SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
#
# SPDX-License-Identifier: CC0-1.0

set -e

if command -v pipetty >/dev/null
then
  exec pipetty "$@"
else
  exec "$@"
fi
