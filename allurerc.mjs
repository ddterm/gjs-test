// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import {defineConfig} from 'allure';

export default defineConfig({
    plugins: {
        awesome: {
            options: {
                singleFile: 'CI' in process.env,
            },
        },
    },
});
