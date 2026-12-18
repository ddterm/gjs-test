// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import {defineConfig} from 'allure';

const ci = 'CI' in process.env;

export default defineConfig({
    globalAttachments: [
        ...ci ? ['**/meson-logs/*.txt'] : [],
    ],
    plugins: {
        awesome: {
            options: {
                singleFile: ci,
            },
        },
    },
});
