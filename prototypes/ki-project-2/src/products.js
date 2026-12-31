/* ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE. */
const library={"Project":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTQgMjBoMTZhMiAyIDAgMCAwIDItMlY4YTIgMiAwIDAgMC0yLTJoLTcuOTNhMiAyIDAgMCAxLTEuNjYtLjlsLS44Mi0xLjJBMiAyIDAgMCAwIDcuOTMgM0g0YTIgMiAwIDAgMC0yIDJ2MTNjMCAxLjEuOSAyIDIgMloiLz48cGF0aCBkPSJNOCAxMHY0Ii8+PHBhdGggZD0iTTEyIDEwdjIiLz48cGF0aCBkPSJNMTYgMTB2NiIvPjwvc3ZnPg==","Urban":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTEwIDEyaDQiLz48cGF0aCBkPSJNMTAgOGg0Ii8+PHBhdGggZD0iTTE0IDIxdi0zYTIgMiAwIDAgMC00IDB2MyIvPjxwYXRoIGQ9Ik02IDEwSDRhMiAyIDAgMCAwLTIgMnY3YTIgMiAwIDAgMCAyIDJoMTZhMiAyIDAgMCAwIDItMlY5YTIgMiAwIDAgMC0yLTJoLTIiLz48cGF0aCBkPSJNNiAyMVY1YTIgMiAwIDAgMSAyLTJoOGEyIDIgMCAwIDEgMiAydjE2Ii8+PC9zdmc+","Research":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTMgN1Y1YTIgMiAwIDAgMSAyLTJoMiIvPjxwYXRoIGQ9Ik0xNyAzaDJhMiAyIDAgMCAxIDIgMnYyIi8+PHBhdGggZD0iTTIxIDE3djJhMiAyIDAgMCAxLTIgMmgtMiIvPjxwYXRoIGQ9Ik03IDIxSDVhMiAyIDAgMCAxLTItMnYtMiIvPjxjaXJjbGUgY3g9IjEyIiBjeT0iMTIiIHI9IjMiLz48cGF0aCBkPSJtMTYgMTYtMS45LTEuOSIvPjwvc3ZnPg==","Design":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0ibTEyLjk5IDYuNzQgMS45MyAzLjQ0Ii8+PHBhdGggZD0iTTE5LjEzNiAxMmExMCAxMCAwIDAgMS0xNC4yNzEgMCIvPjxwYXRoIGQ9Im0yMSAyMS0yLjE2LTMuODQiLz48cGF0aCBkPSJtMyAyMSA4LjAyLTE0LjI2Ii8+PGNpcmNsZSBjeD0iMTIiIGN5PSI1IiByPSIyIi8+PC9zdmc+","Visual":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHJlY3Qgd2lkdGg9IjE4IiBoZWlnaHQ9IjE4IiB4PSIzIiB5PSIzIiByeD0iMiIgcnk9IjIiLz48Y2lyY2xlIGN4PSI5IiBjeT0iOSIgcj0iMiIvPjxwYXRoIGQ9Im0yMSAxNS0zLjA4Ni0zLjA4NmEyIDIgMCAwIDAtMi44MjggMEw2IDIxIi8+PC9zdmc+","Review":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTIwIDEzYzAgNS0zLjUgNy41LTcuNjYgOC45NWExIDEgMCAwIDEtLjY3LS4wMUM3LjUgMjAuNSA0IDE4IDQgMTNWNmExIDEgMCAwIDEgMS0xYzIgMCA0LjUtMS4yIDYuMjQtMi43MmExLjE3IDEuMTcgMCAwIDEgMS41MiAwQzE0LjUxIDMuODEgMTcgNSAxOSA1YTEgMSAwIDAgMSAxIDF6Ii8+PHBhdGggZD0ibTkgMTIgMiAyIDQtNCIvPjwvc3ZnPg==","urban":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTEwIDEyaDQiLz48cGF0aCBkPSJNMTAgOGg0Ii8+PHBhdGggZD0iTTE0IDIxdi0zYTIgMiAwIDAgMC00IDB2MyIvPjxwYXRoIGQ9Ik02IDEwSDRhMiAyIDAgMCAwLTIgMnY3YTIgMiAwIDAgMCAyIDJoMTZhMiAyIDAgMCAwIDItMlY5YTIgMiAwIDAgMC0yLTJoLTIiLz48cGF0aCBkPSJNNiAyMVY1YTIgMiAwIDAgMSAyLTJoOGEyIDIgMCAwIDEgMiAydjE2Ii8+PC9zdmc+","compass":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0ibTEyLjk5IDYuNzQgMS45MyAzLjQ0Ii8+PHBhdGggZD0iTTE5LjEzNiAxMmExMCAxMCAwIDAgMS0xNC4yNzEgMCIvPjxwYXRoIGQ9Im0yMSAyMS0yLjE2LTMuODQiLz48cGF0aCBkPSJtMyAyMSA4LjAyLTE0LjI2Ii8+PGNpcmNsZSBjeD0iMTIiIGN5PSI1IiByPSIyIi8+PC9zdmc+","photo":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHJlY3Qgd2lkdGg9IjE4IiBoZWlnaHQ9IjE4IiB4PSIzIiB5PSIzIiByeD0iMiIgcnk9IjIiLz48Y2lyY2xlIGN4PSI5IiBjeT0iOSIgcj0iMiIvPjxwYXRoIGQ9Im0yMSAxNS0zLjA4Ni0zLjA4NmEyIDIgMCAwIDAtMi44MjggMEw2IDIxIi8+PC9zdmc+","audit":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTIwIDEzYzAgNS0zLjUgNy41LTcuNjYgOC45NWExIDEgMCAwIDEtLjY3LS4wMUM3LjUgMjAuNSA0IDE4IDQgMTNWNmExIDEgMCAwIDEgMS0xYzIgMCA0LjUtMS4yIDYuMjQtMi43MmExLjE3IDEuMTcgMCAwIDEgMS41MiAwQzE0LjUxIDMuODEgMTcgNSAxOSA1YTEgMSAwIDAgMSAxIDF6Ii8+PHBhdGggZD0ibTkgMTIgMiAyIDQtNCIvPjwvc3ZnPg==","map":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTE4IDhjMCAzLjYxMy0zLjg2OSA3LjQyOS01LjM5MyA4Ljc5NWExIDEgMCAwIDEtMS4yMTQgMEM5Ljg3IDE1LjQyOSA2IDExLjYxMyA2IDhhNiA2IDAgMCAxIDEyIDAiLz48Y2lyY2xlIGN4PSIxMiIgY3k9IjgiIHI9IjIiLz48cGF0aCBkPSJNOC43MTQgMTRoLTMuNzFhMSAxIDAgMCAwLS45NDguNjgzbC0yLjAwNCA2QTEgMSAwIDAgMCAzIDIyaDE4YTEgMSAwIDAgMCAuOTQ4LTEuMzE2bC0yLTZhMSAxIDAgMCAwLS45NDktLjY4NGgtMy43MTIiLz48L3N2Zz4=","link":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTkgMTdIN0E1IDUgMCAwIDEgNyA3aDIiLz48cGF0aCBkPSJNMTUgN2gyYTUgNSAwIDEgMSAwIDEwaC0yIi8+PGxpbmUgeDE9IjgiIHgyPSIxNiIgeTE9IjEyIiB5Mj0iMTIiLz48L3N2Zz4=","list":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTEzIDVoOCIvPjxwYXRoIGQ9Ik0xMyAxMmg4Ii8+PHBhdGggZD0iTTEzIDE5aDgiLz48cGF0aCBkPSJtMyAxNyAyIDIgNC00Ii8+PHBhdGggZD0ibTMgNyAyIDIgNC00Ii8+PC9zdmc+","wallet":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTE5IDdWNGExIDEgMCAwIDAtMS0xSDVhMiAyIDAgMCAwIDAgNGgxNWExIDEgMCAwIDEgMSAxdjRoLTNhMiAyIDAgMCAwIDAgNGgzYTEgMSAwIDAgMCAxLTF2LTJhMSAxIDAgMCAwLTEtMSIvPjxwYXRoIGQ9Ik0zIDV2MTRhMiAyIDAgMCAwIDIgMmgxNWExIDEgMCAwIDAgMS0xdi00Ii8+PC9zdmc+","question":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTIuOTkyIDE2LjM0MmEyIDIgMCAwIDEgLjA5NCAxLjE2N2wtMS4wNjUgMy4yOWExIDEgMCAwIDAgMS4yMzYgMS4xNjhsMy40MTMtLjk5OGEyIDIgMCAwIDEgMS4wOTkuMDkyIDEwIDEwIDAgMSAwLTQuNzc3LTQuNzE5Ii8+PHBhdGggZD0iTTkuMDkgOWEzIDMgMCAwIDEgNS44MyAxYzAgMi0zIDMtMyAzIi8+PHBhdGggZD0iTTEyIDE3aC4wMSIvPjwvc3ZnPg==","gears":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTkuNjcxIDQuMTM2YTIuMzQgMi4zNCAwIDAgMSA0LjY1OSAwIDIuMzQgMi4zNCAwIDAgMCAzLjMxOSAxLjkxNSAyLjM0IDIuMzQgMCAwIDEgMi4zMyA0LjAzMyAyLjM0IDIuMzQgMCAwIDAgMCAzLjgzMSAyLjM0IDIuMzQgMCAwIDEtMi4zMyA0LjAzMyAyLjM0IDIuMzQgMCAwIDAtMy4zMTkgMS45MTUgMi4zNCAyLjM0IDAgMCAxLTQuNjU5IDAgMi4zNCAyLjM0IDAgMCAwLTMuMzItMS45MTUgMi4zNCAyLjM0IDAgMCAxLTIuMzMtNC4wMzMgMi4zNCAyLjM0IDAgMCAwIDAtMy44MzFBMi4zNCAyLjM0IDAgMCAxIDYuMzUgNi4wNTFhMi4zNCAyLjM0IDAgMCAwIDMuMzE5LTEuOTE1Ii8+PGNpcmNsZSBjeD0iMTIiIGN5PSIxMiIgcj0iMyIvPjwvc3ZnPg==","site":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0ibTEyIDggNi0zLTYtM3YxMCIvPjxwYXRoIGQ9Im04IDExLjk5LTUuNSAzLjE0YTEgMSAwIDAgMCAwIDEuNzRsOC41IDQuODZhMiAyIDAgMCAwIDIgMGw4LjUtNC44NmExIDEgMCAwIDAgMC0xLjc0TDE2IDEyIi8+PHBhdGggZD0ibTYuNDkgMTIuODUgMTEuMDIgNi4zIi8+PHBhdGggZD0iTTE3LjUxIDEyLjg1IDYuNSAxOS4xNSIvPjwvc3ZnPg==","carbon":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nbm9uZScgc3Ryb2tlPSdibGFjaycgc3Ryb2tlLXdpZHRoPScxLjgnIHN0cm9rZS1saW5lY2FwPSdyb3VuZCcgc3Ryb2tlLWxpbmVqb2luPSdyb3VuZCc+PHBhdGggZD0iTTEwIDEwdi4yQTMgMyAwIDAgMSA4LjkgMTZINWEzIDMgMCAwIDEtMS01LjhWMTBhMyAzIDAgMCAxIDYgMFoiLz48cGF0aCBkPSJNNyAxNnY2Ii8+PHBhdGggZD0iTTEzIDE5djMiLz48cGF0aCBkPSJNMTIgMTloOC4zYTEgMSAwIDAgMCAuNy0xLjdMMTggMTRoLjNhMSAxIDAgMCAwIC43LTEuN0wxNiA5aC4yYTEgMSAwIDAgMCAuOC0xLjdMMTMgM2wtMS40IDEuNSIvPjwvc3ZnPg=="};
function glyph(key){return library[key]?'<span class="libIcon icon" aria-hidden="true" style="--asset:url('+library[key]+')"></span>':ic(key)}
const products=[
 ['Project','项目管理','folder'],['Urban','城市更新','urban'],['Research','前期研究','search'],['Design','建筑设计','compass'],['Visual','设计表达','photo'],['Review','校核复审','audit']
];
const specMap={
 Urban:[
 ['更新研判','快速初判','controls','W1.2','区分现在能推进的事项、需要补充的条件和暂缓决定的事项。','已知条件|待核问题|近期行动','会前初判单'],
 ['更新研判','城市体检','map','W3.2','把问题落到空间单元，登记现象、证据来源与现场调查需求。','调查范围|问题台账|调查点位','体检问题清单'],
 ['更新研判','专项规划','layer','W3.4','从体检问题出发，明确更新单元、目标和近期行动。','上位要求|更新单元|行动清单','更新目标与行动计划'],
 ['更新研判','片区策划','urban','W2.1','围绕更新目标比较首批项目、空间条件和投入次序。','片区边界|项目组合|实施顺序','片区分期建议'],
 ['更新研判','实施方案','task','W6.5','厘清主责单位、投入边界、资金来源和实施前提。','实施主体|分期投入|运营条件','实施责任与路径表'],
 ['实施条件','政策与依据','books','W1.1','记录发布机关、适用范围和时效，保留原文位置。','属地与时点|文件原文|适用条件','更新政策依据表'],
 ['实施条件','资金测算','metric','W2.1','以相同口径核对分项支出和已落实资金。','必要支出|落实凭证|资金缺口','分项资金底表'],
 ['实施条件','更新项目库','folder','W1.1','汇总本项目在城市更新板块发起的任务和成果版本。','项目范围|执行任务|分期成果','更新项目台账']],
 Research:[
 ['研究任务','研究问题','search','W1.1','把需求拆成可核对的问题，明确所需证据。','研究对象|原始资料|待核事项','研究问题清单'],
 ['研究任务','区位与场地','map','W3.1','核对项目位置、周边环境和场地限制。','场地边界|交通到达|现状条件','场地研究结论'],
 ['研究任务','政策研究','books','W1.1','比对文件时效和地域适用性，标出条文出处。','发布部门|适用时间|条款位置','政策梳理表'],
 ['研究任务','案例研究','layer','W4.1','围绕待解决的空间问题做同口径比较。','对标问题|可借鉴做法|适用限制','案例借鉴清单'],
 ['资料管理','证据索引','link','W1.1','从本项目的资料版本追溯每一条研究依据。','原文|出处|当前版本','研究依据索引'],
 ['资料管理','资料缺口','file','W1.1','查看因缺少材料而暂停的工作，补齐后回到原任务。','缺少材料|责任人|受影响任务','补件清单']],
 Design:[
 ['设计推演','设计任务书','file','W2.3','核对项目目标、功能规模和控制条件。','使用需求|控制指标|确认范围','设计任务书'],
 ['设计推演','概念方向','branch','W5.1','先选择进入推演的设计方向，正式定向留到 05.9。','空间主张|方向初选|待验证条件','方向比较与选择'],
 ['设计推演','总平与体量','box','W5.2','在同一场地边界和控制条件下推演体量与总平。','总平布局|体量关系|指标速核','体量与场地组织'],
 ['设计推演','功能与流线','chain','W5.3','分离主要人流、服务和后勤交通，定位相互冲突的位置。','功能分区|交通路径|冲突位置','流线分析'],
 ['设计推演','立面与空间','compass','W5.4','比较立面、重点空间和环境回应。','立面策略|重点空间|材料选择','空间表达方案'],
 ['方案确认','方案比选','controls','W5.5','比较空间、成本与实施条件，确认最终方向。','比较基准|综合评价|方案定向','正式定向记录'],
 ['方案确认','深化与图模','plan','W6.3','核对当前图纸、模型和指标是否引用同一版。','图纸版本|模型版本|待复核项','深化与图模清单']],
 Visual:[
 ['成果制作','分章出图','layer','W7.1','选取可沿用的章节结论，分派分析图和图页制作。','引用结论|出图任务|图页版本','分章图件'],
 ['成果制作','汇报合成','books','W7.2','核对叙事顺序，汇合已确认的图文和指标。','汇报提纲|图文编排|统一校对','汇报合成稿'],
 ['成果制作','交互展示','controls','W7.3','梳理展示场景、切换方式和数据出处。','展示场景|交互逻辑|预览验收','交互演示稿'],
 ['成果制作','效果图与影片','photo','W7.4','明确机位、模型版本与表达意图，区分示意内容与已核图面。','机位|图像任务|成片检查','视觉任务单'],
 ['发布准备','确认版预览','eye','W8.1','仅显示本项目已确认的有效成果。','选版|核对范围|导出','确认版清单'],
 ['发布准备','归档清单','archive','W8.1','检查成果版本、交付条件和未决事项。','成果目录|本地导出|未决事项','归档核查单']],
 Review:[
 ['项目校审','校审队列','task','W6.5','优先检查已有草稿和受上游版本变化影响的任务。','检查依据|反馈与修订|交接','校审意见'],
 ['项目校审','指标核对','metric','W6.5','查看当前指标表，登记需要复算的数值和口径。','控制值|方案值|差异说明','指标复核表'],
 ['项目校审','图模一致性','box','W6.3','核对图纸、模型和展示稿引用的版本。','图号|模型版本|差异定位','图模核对记录'],
 ['项目校审','规范查证','books','W6.4','保留适用条文的原文位置和需要专业确认的问题。','适用范围|条文依据|专业复核','规范待查清单'],
 ['问题跟踪','变更复核','undo','W6.5','追踪依据变化触发的待复核任务。','变更来源|影响范围|处理记录','变更复核意见'],
 ['问题跟踪','复查记录','history','W6.5','按时间回看检查、退回和复核意见。','问题位置|修订版本|复核结论','复查记录']]
};
let product='Project',feature=0;
const locations=new Map();
const activeFeature=()=>specMap[product]?.[feature];
function areaRows(m=product,n=feature){
 const x=specMap[m][n],name=x[1];
 return tasks().filter(t=>{
  if(m==='Urban'&&name==='更新项目库')return t.product==='Urban';
  if(name==='资料缺口')return t.status==='wait';
  if(name==='校审队列')return ['review','recheck'].includes(t.status);
  if(name==='变更复核')return t.status==='recheck';
  if(t.product===m&&t.feature===name)return true;
  if(t.product&&t.product!=='Project')return t.delegate===m&&t.delegateView===name;
  if(m==='Urban')return false;
  if(m==='Research')return name==='区位与场地'?/^W3\./.test(t.w):name==='案例研究'?/^W4\./.test(t.w):name==='研究问题'&&t.w==='W1.1';
  if(m==='Design'&&name==='深化与图模')return /^W6\.[1-4]/.test(t.w);
  return t.w===x[3];
 });
}
function sectionMenu(){
 let html='',last='';
 specMap[product].forEach(([group,symbol,icon],idx)=>{
  if(group!==last){html+=(last?'</div>':'')+`<div class="sideBlock"><div class="sideLabel">${group}</div>`;last=group}
  const len=areaRows(product,idx).length;
  const n=symbol==='证据索引'?P().docs.length:symbol==='确认版预览'?tasks().filter(t=>t.approved).length:symbol==='复查记录'?'':len||'';
  html+=menuItem(symbol,icon,'feature',idx,n,feature===idx)
 });
 return html+'</div>'
}
function keepLocation(){
 locations.set(P().id+'/'+product,{feature,tab,stage,logFilter,filter,desk:ws.show,scroll:$('drawer').scrollTop})
}
function pickProduct(k){
 keepLocation();
 product=k;const h=locations.get(P().id+'/'+k);
 deskOff();if(k==='Project')ws.show=h?.desk??true;if(narrow())ws.chat=false;
 feature=h?.feature??({Design:1}[k]||0);
 tab=h?.tab??0;stage=h?.stage??-1;filter=h?.filter??'all';logFilter=h?.logFilter??'全部';
 if(tinyScreen.matches)expanded=true;
 else {compact=false;try{localStorage.setItem('kp2-sidebar','0')}catch{}}
 render();$('drawer').scrollTop=h?.scroll||0;
 const selected=$('drawer').querySelector('.selected');
 if(selected&&selected.getBoundingClientRect().bottom>innerHeight)selected.scrollIntoView({block:'nearest'});
 window.scrollTo(0,0);
}

