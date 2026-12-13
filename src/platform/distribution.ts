// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
// Only the standalone distribution runs directly from a file. Keep all local
// paths out of public links, including parent directories and query parameters.
export const portable = typeof location !== 'undefined' && location.protocol === 'file:'
export const legalURL = portable ? './dist/legal.html' : './legal.html'
export const publicSite = 'https://hanzzza.github.io/vector-field-workbench-open/'
