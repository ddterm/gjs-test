# SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
#
# SPDX-License-Identifier: MIT

project(
  'gjs-test',
  meson_version: '>= 1.3.0',
  license: 'MIT',
  license_files: 'LICENSE',
)

sources = files(
  'assert.js',
  'inspect.js',
  'reporter.js',
  'runner.js',
  'yaml.js',
)

install_dir = get_option('install_dir')
install_tag = get_option('install_tag')

outputs = []
fs = import('fs')

foreach source : sources
  outputs += fs.copyfile(
    source,
    install: install_dir != '',
    install_dir: install_dir,
    install_tag: install_tag,
  )
endforeach

if get_option('tests')
  gjs_bug_workaround_self_hosted_file = custom_target(
    output: 'self-hosted',
    command: ['touch', '@OUTPUT@']
  )

  subdir('tests')
endif
