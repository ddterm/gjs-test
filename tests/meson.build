# SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
#
# SPDX-License-Identifier: MIT

coverage = get_option('coverage')
gjs = find_program('gjs', version: coverage ? '>=1.90.1' : '>=1.80.0')

test_extra_sources = [
  fs.copyfile('inspect-samples.js'),
  fs.copyfile('yaml-samples.js'),
]

if coverage
  test_extra_sources += gjs_bug_workaround_self_hosted_file
endif

foreach test_file : files('assert.js', 'inspect.js', 'simple.js', 'yaml.js')
  test_name = fs.stem(test_file)
  test_args = []

  if coverage
    test_args += [
      '--coverage-output',
      meson.project_build_root(),
      '--coverage-prefix',
      meson.project_build_root(),
    ]
  endif

  test_args += [
    '-m',
    fs.copyfile(test_file),
    '--snapshot-directory',
    meson.current_source_dir() / 'snapshots',
  ]

  test(
    test_name,
    gjs,
    args: test_args,
    depends: [outputs, test_extra_sources],
    protocol: 'tap',
    timeout: 5,
    is_parallel: not coverage,
    workdir: meson.project_build_root(),
  )
endforeach

if coverage
  lcov = find_program('lcov', required: false, disabler: true)
  genhtml = find_program('genhtml', required: false, disabler: true)

  lcov_args = [
    '-v',
    '--exclude=tests/*',
    '--exclude=self-hosted',
    '--branch-coverage',
    '--ignore-errors=inconsistent',  # spidermonkey outputs duplicate function names
    '--forget-test-names',
  ]

  run_target(
    'coverage-genhtml',
    command: [
      genhtml,
      lcov_args,
      '--output-directory',
      meson.project_build_root() / 'coverage',
      '--legend',
      '--show-details',
      '--keep-going',
      meson.project_build_root() / 'coverage.lcov',
    ],
  )

  run_target(
    'coverage-summary',
    command: [lcov, '--summary', meson.project_build_root() / 'coverage.lcov', lcov_args],
  )

  run_target(
    'coverage-clean',
    command: ['rm', '-f', meson.project_build_root() / 'coverage.lcov']
  )
endif
