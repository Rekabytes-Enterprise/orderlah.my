#!/bin/sh
# Adapted from Rooxcode/Mokara: apply committed pending migrations before serving.
# A migration failure stops startup. No seeds, resets or schema pushes.
set -e
orderlah-db migrate deploy
exec orderlah
