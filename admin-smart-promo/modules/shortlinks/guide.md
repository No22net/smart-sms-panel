# shortlinks - tracked link per campaign

Set `settings.shortBaseUrl` (e.g. `https://go.example.com`) and `shortLink: true` on a campaign. One short code per campaign redirects (302) to the campaign link; clicks are counted in the report. Only http(s) targets are ever redirected to.
Mount `GET /s/:code` (the same catch-all handler serves it; map your short domain to it).
