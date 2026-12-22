# Changelog

## [10.1.4](https://github.com/sergienko4/israeli-bank-scrapers/compare/v10.1.3...v10.1.4) (2026-12-22)


### Bug Fixes

* name jwt claim failure step and binding ([#954](https://github.com/sergienko4/israeli-bank-scrapers/issues/954)) ([05cb97b](https://github.com/sergienko4/israeli-bank-scrapers/commit/05cb97bb00e902ab2b46e49b18dab02390c1f2a0))

## [10.1.3](https://github.com/sergienko4/israeli-bank-scrapers/compare/v10.1.2...v10.1.3) (2026-12-20)


### Bug Fixes

* preserve BaNCS signed amounts and order ([#947](https://github.com/sergienko4/israeli-bank-scrapers/issues/947)) ([32f4e56](https://github.com/sergienko4/israeli-bank-scrapers/commit/32f4e561047f4c62b0bffa3f278bebffc3e9b3df))

## [10.1.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v10.1.1...v10.1.2) (2026-12-15)


### Bug Fixes

* **currency:** map currency symbols to ISO codes ([#940](https://github.com/sergienko4/israeli-bank-scrapers/issues/940)) ([80161ac](https://github.com/sergienko4/israeli-bank-scrapers/commit/80161accfea4696aab0d34ba1ef7b32aa1236d64)), closes [#931](https://github.com/sergienko4/israeli-bank-scrapers/issues/931)
* **fetch:** refuse redirects by default ([#916](https://github.com/sergienko4/israeli-bank-scrapers/issues/916)) ([f08748c](https://github.com/sergienko4/israeli-bank-scrapers/commit/f08748c8d88fedcc9a900975ad4910312231b478))
* **pipeline:** bound scrapes and hide bank text ([#923](https://github.com/sergienko4/israeli-bank-scrapers/issues/923)) ([1b207d0](https://github.com/sergienko4/israeli-bank-scrapers/commit/1b207d02a02e1badd74d44786113ca73378a6e30))
* **pipeline:** raise warm-token tag scrypt cost ([#924](https://github.com/sergienko4/israeli-bank-scrapers/issues/924)) ([dc1434f](https://github.com/sergienko4/israeli-bank-scrapers/commit/dc1434f803bba34b08f6d1b3be625d2982c9ec57))
* **pipeline:** transport, balance and token fixes ([#930](https://github.com/sergienko4/israeli-bank-scrapers/issues/930)) ([b5912cc](https://github.com/sergienko4/israeli-bank-scrapers/commit/b5912cc9040724bdfd05950cd71b36af7399acab))
* Treat dropped diff blocks as incomplete coverage ([#897](https://github.com/sergienko4/israeli-bank-scrapers/issues/897)) ([b25ca2c](https://github.com/sergienko4/israeli-bank-scrapers/commit/b25ca2c232cc88349ed2cc44824a1a8c0bb2e793))
* Treat Titan empty window as no rows ([#912](https://github.com/sergienko4/israeli-bank-scrapers/issues/912)) ([8962eeb](https://github.com/sergienko4/israeli-bank-scrapers/commit/8962eeb4c970c32ea0146bd3acd4663f475f62e3))
* **visacal:** map billed amount to chargedAmount ([#938](https://github.com/sergienko4/israeli-bank-scrapers/issues/938)) ([a272e2d](https://github.com/sergienko4/israeli-bank-scrapers/commit/a272e2de68d29bd70cb94b7c3aa392e14cb34a5b)), closes [#931](https://github.com/sergienko4/israeli-bank-scrapers/issues/931)


### Performance Improvements

* **pipeline:** decode a warm bundle once per run ([#932](https://github.com/sergienko4/israeli-bank-scrapers/issues/932)) ([4a54455](https://github.com/sergienko4/israeli-bank-scrapers/commit/4a54455bed809732337e601d38e9b8cc3e5268e4))

## [10.1.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v10.1.0...v10.1.1) (2026-11-21)


### Bug Fixes

* **hapoalim:** recover an expired warm session ([#883](https://github.com/sergienko4/israeli-bank-scrapers/issues/883)) ([f34f19b](https://github.com/sergienko4/israeli-bank-scrapers/commit/f34f19b99f6b3f260a4662a42652dee4ab621721))
* **ring:** keep warm bcKey with cookies ([#886](https://github.com/sergienko4/israeli-bank-scrapers/issues/886)) ([e71cf7b](https://github.com/sergienko4/israeli-bank-scrapers/commit/e71cf7b250ccb708df2f7b921ffd5127d635e6f0))
* **ring:** keep warm session cookies ([#885](https://github.com/sergienko4/israeli-bank-scrapers/issues/885)) ([b093ad9](https://github.com/sergienko4/israeli-bank-scrapers/commit/b093ad97e9ccd0de8cd21522c93c34a9538261d7))

## [10.1.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v10.0.1...v10.1.0) (2026-11-19)


### Features

* add run cancellation and deadlines ([#864](https://github.com/sergienko4/israeli-bank-scrapers/issues/864)) ([6388538](https://github.com/sergienko4/israeli-bank-scrapers/commit/6388538d3453d5ba6068f1296e24514ddd839b00))
* automate release compatibility versions ([#873](https://github.com/sergienko4/israeli-bank-scrapers/issues/873)) ([589896a](https://github.com/sergienko4/israeli-bank-scrapers/commit/589896a623a5f14f0618295a657550f6f93928f8))
* export the public runtime enums ([#875](https://github.com/sergienko4/israeli-bank-scrapers/issues/875)) ([6573bb5](https://github.com/sergienko4/israeli-bank-scrapers/commit/6573bb5650a2f251a1f12f2adcdec4f12e7018a7))
* gate symbol-level dead code ([#791](https://github.com/sergienko4/israeli-bank-scrapers/issues/791)) ([1dba151](https://github.com/sergienko4/israeli-bank-scrapers/commit/1dba1510eb71200acca4a019afedf18d1da94ce1))
* harden redaction and warm-token binding ([#871](https://github.com/sergienko4/israeli-bank-scrapers/issues/871)) ([45a9e4c](https://github.com/sergienko4/israeli-bank-scrapers/commit/45a9e4c2991be748cffad67f7fe241806ca9b1ec))
* omit bank text by default and share result guards ([#868](https://github.com/sergienko4/israeli-bank-scrapers/issues/868)) ([5c27c28](https://github.com/sergienko4/israeli-bank-scrapers/commit/5c27c288d0313831d9b546816422f5fbf6d62192))
* **pepper:** derive the device name per user ([#877](https://github.com/sergienko4/israeli-bank-scrapers/issues/877)) ([b614cf0](https://github.com/sergienko4/israeli-bank-scrapers/commit/b614cf0d4c8cd0e707e2a53291bd601a6e8b354a))
* use the Hapoalim app flow ([#785](https://github.com/sergienko4/israeli-bank-scrapers/issues/785)) ([f3214a9](https://github.com/sergienko4/israeli-bank-scrapers/commit/f3214a98cca8f77bc7574f19920e04c281d607b3))
* validate options and credentials at the public boundary ([#869](https://github.com/sergienko4/israeli-bank-scrapers/issues/869)) ([c299939](https://github.com/sergienko4/israeli-bank-scrapers/commit/c299939f405acbdc8184294dabf1c6baf56a9cf4))


### Bug Fixes

* **amex:** restore ring login behind the edge ([#874](https://github.com/sergienko4/israeli-bank-scrapers/issues/874)) ([5830c72](https://github.com/sergienko4/israeli-bank-scrapers/commit/5830c722f1f2b4cf216e89c75ca0d730323339eb))
* **amex:** send the app's ring request headers ([#879](https://github.com/sergienko4/israeli-bank-scrapers/issues/879)) ([23771f0](https://github.com/sergienko4/israeli-bank-scrapers/commit/23771f08a58cbed9ecc1349f284b8ecb2a4c9e9e))
* bound response bodies and classify transport failures ([#863](https://github.com/sergienko4/israeli-bank-scrapers/issues/863)) ([6b62c20](https://github.com/sergienko4/israeli-bank-scrapers/commit/6b62c20f36404aadff49659844088c4104ce2a73))
* **ci:** retain safe capture diagnostics ([#774](https://github.com/sergienko4/israeli-bank-scrapers/issues/774)) ([321c9e3](https://github.com/sergienko4/israeli-bank-scrapers/commit/321c9e3bdd85655856ce1dcca4432fecfe6d490f))
* close warm-token review gaps ([#872](https://github.com/sergienko4/israeli-bank-scrapers/issues/872)) ([0f55397](https://github.com/sergienko4/israeli-bank-scrapers/commit/0f553977c5c358d5bf3b42395d6429fa3b3ddd48))
* contain throwing body checks and patches ([#779](https://github.com/sergienko4/israeli-bank-scrapers/issues/779)) ([538e3be](https://github.com/sergienko4/israeli-bank-scrapers/commit/538e3bebadceb3427c668fd24961d5f7850e5835))
* **fibi:** log in without the portal page ([#776](https://github.com/sergienko4/israeli-bank-scrapers/issues/776)) ([ecee5a0](https://github.com/sergienko4/israeli-bank-scrapers/commit/ecee5a0a2d20d72a1145ce22c93907c3d04facf5))
* harden graphql, pagination and auth classification ([#862](https://github.com/sergienko4/israeli-bank-scrapers/issues/862)) ([c877264](https://github.com/sergienko4/israeli-bank-scrapers/commit/c8772640cab12c913df73986a065995a1dcd48cb))
* harden Hapoalim device identity ([#788](https://github.com/sergienko4/israeli-bank-scrapers/issues/788)) ([1312c57](https://github.com/sergienko4/israeli-bank-scrapers/commit/1312c576913fc944c72f6172e6a071577902a1dc))
* harden run diagnostics against descriptor reuse, last-phase mediators and long fold chains ([#783](https://github.com/sergienko4/israeli-bank-scrapers/issues/783)) ([b81f34b](https://github.com/sergienko4/israeli-bank-scrapers/commit/b81f34bc14bbd9877364dff7cd58a52ac06fea71))
* isolate run diagnostics per execution ([#782](https://github.com/sergienko4/israeli-bank-scrapers/issues/782)) ([93fbb39](https://github.com/sergienko4/israeli-bank-scrapers/commit/93fbb3922777bf14f86571e779fc6a6f88c23321))
* release header-only challenge bodies ([#867](https://github.com/sergienko4/israeli-bank-scrapers/issues/867)) ([db532c5](https://github.com/sergienko4/israeli-bank-scrapers/commit/db532c588f07bd6e603b17f5840eab920caaa3fe))
* scope the Hapoalim note to 10.1.0 ([#787](https://github.com/sergienko4/israeli-bank-scrapers/issues/787)) ([1e8c4ec](https://github.com/sergienko4/israeli-bank-scrapers/commit/1e8c4ec5b89a3f4a85050f0bc6fa27b8d350ce5c))
* **trace:** bound the run-stamp retention set ([#878](https://github.com/sergienko4/israeli-bank-scrapers/issues/878)) ([d2465ea](https://github.com/sergienko4/israeli-bank-scrapers/commit/d2465ead24c5ce3a2d31c8bcae1253ea2f37c8e5))
* **trace:** never evict a fold-window stamp ([#880](https://github.com/sergienko4/israeli-bank-scrapers/issues/880)) ([1f346e2](https://github.com/sergienko4/israeli-bank-scrapers/commit/1f346e257821060f146d4923d662d2e1b43bf91f))
* type expired Discount passwords ([#853](https://github.com/sergienko4/israeli-bank-scrapers/issues/853)) ([8ec5456](https://github.com/sergienko4/israeli-bank-scrapers/commit/8ec5456ade08df47dcd83acff516aebf154b851a))

## [10.0.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v10.0.0...v10.0.1) (2026-11-10)


### Bug Fixes

* **leumi:** accept an empty transaction window ([#747](https://github.com/sergienko4/israeli-bank-scrapers/issues/747)) ([d8281e4](https://github.com/sergienko4/israeli-bank-scrapers/commit/d8281e47be614c6436f1c6459d6a1b598e1604c8))

## [10.0.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v9.0.0...v10.0.0) (2026-11-09)


### ⚠ BREAKING CHANGES

* Deprecated legacy ScraperOptions fields, IScraper stub methods, and legacy types are removed in the v10.0.0 API surface.
* Remove browser-only ScraperOptions fields.
* Starting with 10.0.0, the fork is distributed under PolyForm-Noncommercial-1.0.0. Review LICENSE for permitted non-commercial uses; commercial use outside those permitted purposes requires a separate paid commercial license.
* CompanyTypes.Behatsdaa and CompanyTypes.BeyahadBishvilha were removed from CompanyTypes and SCRAPERS. createScraper() now throws for any company id that is not registered in the Pipeline registry.

### Features

* add browserless flow infrastructure (part 1/2) ([#723](https://github.com/sergienko4/israeli-bank-scrapers/issues/723)) ([5bf46ff](https://github.com/sergienko4/israeli-bank-scrapers/commit/5bf46ffa1c43051dd5a265eb8b0ffd0c53813af0))
* **amex:** log in over the API, no browser ([#692](https://github.com/sergienko4/israeli-bank-scrapers/issues/692)) ([46bb829](https://github.com/sergienko4/israeli-bank-scrapers/commit/46bb829b4fb9f7f51610f7725c0b84887a00adf0))
* **api-direct:** card guards (part 3/3) ([#689](https://github.com/sergienko4/israeli-bank-scrapers/issues/689)) ([ed8c00f](https://github.com/sergienko4/israeli-bank-scrapers/commit/ed8c00fc7f272528487f817310c96194993368fc))
* **api-direct:** card login flow (part 2/3) ([#688](https://github.com/sergienko4/israeli-bank-scrapers/issues/688)) ([17fe191](https://github.com/sergienko4/israeli-bank-scrapers/commit/17fe191732b53afa3ea9830846e38a6b4a2d6ba2))
* **api-direct:** card transport (part 1/3) ([#687](https://github.com/sergienko4/israeli-bank-scrapers/issues/687)) ([497af67](https://github.com/sergienko4/israeli-bank-scrapers/commit/497af676d1e08589943543609c59f23697066e28))
* **api-direct:** Discount engine (part 1/2) ([#707](https://github.com/sergienko4/israeli-bank-scrapers/issues/707)) ([5100410](https://github.com/sergienko4/israeli-bank-scrapers/commit/5100410079e1a2422cc16fc76daab3869f5a5b10))
* **api-direct:** FIBI device auth (part 2/3) ([#702](https://github.com/sergienko4/israeli-bank-scrapers/issues/702)) ([30c20ac](https://github.com/sergienko4/israeli-bank-scrapers/commit/30c20accf26d0f2c5348268739cba5754a4a6208))
* **api-direct:** FIBI engine (part 1/3) ([#701](https://github.com/sergienko4/israeli-bank-scrapers/issues/701)) ([1e7fae6](https://github.com/sergienko4/israeli-bank-scrapers/commit/1e7fae61ed0e902e3db8d216cea9b292b6f319a2))
* **api-direct:** Yahav engine (part 1/2) ([#699](https://github.com/sergienko4/israeli-bank-scrapers/issues/699)) ([9c91121](https://github.com/sergienko4/israeli-bank-scrapers/commit/9c911213dc77394a00c0e2beafcff805d4319333))
* **beinleumi:** log in over the API (part 3/3) ([#703](https://github.com/sergienko4/israeli-bank-scrapers/issues/703)) ([e6ba199](https://github.com/sergienko4/israeli-bank-scrapers/commit/e6ba199464c7911136a95adcaa37661ac12687d7))
* **discount:** log in over the API (part 2/2) ([#708](https://github.com/sergienko4/israeli-bank-scrapers/issues/708)) ([189b931](https://github.com/sergienko4/israeli-bank-scrapers/commit/189b931d80849f9d3d10fb90132874fb7aed737a))
* **fetch:** cookie session and redirect policies ([#694](https://github.com/sergienko4/israeli-bank-scrapers/issues/694)) ([2368f90](https://github.com/sergienko4/israeli-bank-scrapers/commit/2368f90543be3598645b5f3e846689bf70cdb2a2))
* **flow:** form-encoded login steps and guards ([#696](https://github.com/sergienko4/israeli-bank-scrapers/issues/696)) ([d3dd646](https://github.com/sergienko4/israeli-bank-scrapers/commit/d3dd646c436994ade94efac0321967b3a4baf4a9))
* **hapoalim:** log in over the API, no browser ([#697](https://github.com/sergienko4/israeli-bank-scrapers/issues/697)) ([7ebf89c](https://github.com/sergienko4/israeli-bank-scrapers/commit/7ebf89cde623e4dbabc30df98a4abc3cd0b99e43))
* **isracard:** log in over the API, no browser ([#691](https://github.com/sergienko4/israeli-bank-scrapers/issues/691)) ([b08180d](https://github.com/sergienko4/israeli-bank-scrapers/commit/b08180d56dd831efa1aaad73401c7c8b20c27f71))
* **massad:** log in over the API, no browser ([#704](https://github.com/sergienko4/israeli-bank-scrapers/issues/704)) ([1e4cddf](https://github.com/sergienko4/israeli-bank-scrapers/commit/1e4cddf50739b7ac70ee7b7e198be69c1ced5766))
* **max:** log in over the API, no browser ([#693](https://github.com/sergienko4/israeli-bank-scrapers/issues/693)) ([0e1e306](https://github.com/sergienko4/israeli-bank-scrapers/commit/0e1e3068709e75d6ba101c8e0cdc74bbbae46b49))
* **mercantile:** log in over the API, no browser ([#710](https://github.com/sergienko4/israeli-bank-scrapers/issues/710)) ([3520f42](https://github.com/sergienko4/israeli-bank-scrapers/commit/3520f424d4b96b9151f112ed8ba6f7178290d075))
* migrate Leumi to API-direct (part 2/2) ([#724](https://github.com/sergienko4/israeli-bank-scrapers/issues/724)) ([19d6ce3](https://github.com/sergienko4/israeli-bank-scrapers/commit/19d6ce3f8ad6c2a84df1cf2cc538b18ff08dc79f))
* **mizrahi:** log in over the API, no browser ([#695](https://github.com/sergienko4/israeli-bank-scrapers/issues/695)) ([b7d437d](https://github.com/sergienko4/israeli-bank-scrapers/commit/b7d437dde4c8c3b4a08994c23065f8b202689541))
* **otsar:** log in over the API, no browser ([#705](https://github.com/sergienko4/israeli-bank-scrapers/issues/705)) ([45e6c21](https://github.com/sergienko4/israeli-bank-scrapers/commit/45e6c21f2dc48f0016cab581000b1320d940648b))
* **pagi:** log in over the API, no browser ([#706](https://github.com/sergienko4/israeli-bank-scrapers/issues/706)) ([d1a8877](https://github.com/sergienko4/israeli-bank-scrapers/commit/d1a8877f5822a7c145e6baf5f82338241c98c278))
* remove Behatsdaa, BeyahadBishvilha ([#722](https://github.com/sergienko4/israeli-bank-scrapers/issues/722)) ([21b964f](https://github.com/sergienko4/israeli-bank-scrapers/commit/21b964f39f684555fcb239737123e250d877b56f))
* **visacal:** log in over the API, no browser ([#690](https://github.com/sergienko4/israeli-bank-scrapers/issues/690)) ([1a99d58](https://github.com/sergienko4/israeli-bank-scrapers/commit/1a99d58bbea3d67841fe83730933f5ff5adc14c7))
* **yahav:** log in via the mobile API (part 2/2) ([#700](https://github.com/sergienko4/israeli-bank-scrapers/issues/700)) ([4cf8bf1](https://github.com/sergienko4/israeli-bank-scrapers/commit/4cf8bf143eae5a3fdac338458cb05869d7c873ca))


### Bug Fixes

* **ci:** let portable-map lookups read all input ([#686](https://github.com/sergienko4/israeli-bank-scrapers/issues/686)) ([4dd5247](https://github.com/sergienko4/israeli-bank-scrapers/commit/4dd5247b7e60cebf06e912370ba5a8f745bff53a))
* **deps:** resolve minimatch and glob dependabot alerts ([#742](https://github.com/sergienko4/israeli-bank-scrapers/issues/742)) ([38de4bc](https://github.com/sergienko4/israeli-bank-scrapers/commit/38de4bccac3028672f465e02e39622bb863bc370))
* **docs:** fix typedoc on minimatch 11 and migrate to zensical ([#744](https://github.com/sergienko4/israeli-bank-scrapers/issues/744)) ([6509415](https://github.com/sergienko4/israeli-bank-scrapers/commit/6509415899cca07b6a61e49ccf68f54dc93acd5f))
* **docs:** resolve ESM minimatch from typedoc package context ([#746](https://github.com/sergienko4/israeli-bank-scrapers/issues/746)) ([b07c2f7](https://github.com/sergienko4/israeli-bank-scrapers/commit/b07c2f7dac8fb14b63f73a77e9b7f5ceb0cae8ce))
* show Max transactions in real-test output ([#730](https://github.com/sergienko4/israeli-bank-scrapers/issues/730)) ([85fc448](https://github.com/sergienko4/israeli-bank-scrapers/commit/85fc4481e70353048bfb2c66a3aad5b97d6d6b31))
* **yahav:** refused login is INVALID_PASSWORD ([#709](https://github.com/sergienko4/israeli-bank-scrapers/issues/709)) ([b350151](https://github.com/sergienko4/israeli-bank-scrapers/commit/b350151398754a07e9d338d9be596c5209c5e216))


### Code Refactoring

* remove legacy API surface, unused deps, and switch to PolyForm-Noncommercial-1.0.0 ([#741](https://github.com/sergienko4/israeli-bank-scrapers/issues/741)) ([183d927](https://github.com/sergienko4/israeli-bank-scrapers/commit/183d9274ac596e0707ff639d07ecb22d98ba2212))
* remove the browser execution path ([#737](https://github.com/sergienko4/israeli-bank-scrapers/issues/737)) ([3a24238](https://github.com/sergienko4/israeli-bank-scrapers/commit/3a242386bb50ad7e933343613fb0902e25859e5c))


### Miscellaneous

* adopt PolyForm-Noncommercial-1.0.0 for future releases ([#732](https://github.com/sergienko4/israeli-bank-scrapers/issues/732)) ([b805e41](https://github.com/sergienko4/israeli-bank-scrapers/commit/b805e412ff119690174df0b68e7a2d2ee82f1dc1))

## [9.0.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.8.0...v9.0.0) (2026-10-25)


### ⚠ BREAKING CHANGES

* Node 22 is no longer supported. engines.node is now >= 24.11.0 and the published bundle targets Node 24.

### Features

* **browser-stack:** gate the Juggler protocol in CI (part 2/5) ([#644](https://github.com/sergienko4/israeli-bank-scrapers/issues/644)) ([9400e67](https://github.com/sergienko4/israeli-bank-scrapers/commit/9400e675b13ddd0920780a2a2b36f2089ade5840))
* **launcher:** warn on an untested browser stack (part 4/5) ([#646](https://github.com/sergienko4/israeli-bank-scrapers/issues/646)) ([30f96cd](https://github.com/sergienko4/israeli-bank-scrapers/commit/30f96cd6ffaf880c86e26e0a69711e7126e4f978))
* require Node 24.11 or later ([#667](https://github.com/sergienko4/israeli-bank-scrapers/issues/667)) ([03979b4](https://github.com/sergienko4/israeli-bank-scrapers/commit/03979b41b71db7625e5460d3e8d99a63070c8278))


### Bug Fixes

* **browser-stack:** Camoufox v156 and the 1.64 routing shim (part 3/5) ([#645](https://github.com/sergienko4/israeli-bank-scrapers/issues/645)) ([9c644d0](https://github.com/sergienko4/israeli-bank-scrapers/commit/9c644d0c89897b89951fd1fad24473b1e8e00103))
* **browser-stack:** support playwright-core 1.64 ([#656](https://github.com/sergienko4/israeli-bank-scrapers/issues/656)) ([9a475e2](https://github.com/sergienko4/israeli-bank-scrapers/commit/9a475e2fc42c895879a9c69d92e45e335168b7b3))
* **onezero:** pass the Cloudflare edge with the app TLS fingerprint ([#666](https://github.com/sergienko4/israeli-bank-scrapers/issues/666)) ([a919268](https://github.com/sergienko4/israeli-bank-scrapers/commit/a9192684e75f47c460631864ab0881e49a2d7155))
* **release:** handle several notes per version ([#668](https://github.com/sergienko4/israeli-bank-scrapers/issues/668)) ([d86d133](https://github.com/sergienko4/israeli-bank-scrapers/commit/d86d13356b35a35e716f9bbba9011eca041ecddd))

## [8.8.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.7.4...v8.8.0) (2026-10-11)


### Features

* **mizrahi:** move Mizrahi to the api-direct hard model ([#618](https://github.com/sergienko4/israeli-bank-scrapers/issues/618)) ([e3ff2a0](https://github.com/sergienko4/israeli-bank-scrapers/commit/e3ff2a05c6c19c9ae1df2269e9b4159d572c86c3))


### Bug Fixes

* **ci:** replace unpinned npm installs ([#607](https://github.com/sergienko4/israeli-bank-scrapers/issues/607)) ([b3de24c](https://github.com/sergienko4/israeli-bank-scrapers/commit/b3de24c43629902d819c6c7eb8e1085f26e954ef))
* **mizrahi:** ignore row position in overlap check ([#623](https://github.com/sergienko4/israeli-bank-scrapers/issues/623)) ([efbb979](https://github.com/sergienko4/israeli-bank-scrapers/commit/efbb9799358949fbc110118a1273e53050ac0017))
* **scrape:** prefer ISO currency over numeric enum ([#616](https://github.com/sergienko4/israeli-bank-scrapers/issues/616)) ([e451b32](https://github.com/sergienko4/israeli-bank-scrapers/commit/e451b32f9c93e5b2032f4a2cd8bee9f4c002a7ee))
* **security:** redact JSON parse excerpts ([#609](https://github.com/sergienko4/israeli-bank-scrapers/issues/609)) ([664cdb5](https://github.com/sergienko4/israeli-bank-scrapers/commit/664cdb5b82c625f5bd2b093b11d158df781dfa97))
* **test-tools:** harden fixture PII redaction and gate ([#615](https://github.com/sergienko4/israeli-bank-scrapers/issues/615)) ([04b7d67](https://github.com/sergienko4/israeli-bank-scrapers/commit/04b7d67347ab05f5f01413abc1f86053e196e762))
* **test-tools:** resolve PR [#615](https://github.com/sergienko4/israeli-bank-scrapers/issues/615) PII gate review ([#619](https://github.com/sergienko4/israeli-bank-scrapers/issues/619)) ([ff3fcd5](https://github.com/sergienko4/israeli-bank-scrapers/commit/ff3fcd5f0e5d33dc2251bff83f70daa50d5e2e50))

## [8.7.4](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.7.3...v8.7.4) (2026-10-02)


### Bug Fixes

* **pepper:** add opt-in durable device auth ([#599](https://github.com/sergienko4/israeli-bank-scrapers/issues/599)) ([68b7fa1](https://github.com/sergienko4/israeli-bank-scrapers/commit/68b7fa1ab4e241365ad6553b122753f4af9894e6))
* **security:** resolve Dependabot [#50](https://github.com/sergienko4/israeli-bank-scrapers/issues/50) and stale Scorecard alert [#63](https://github.com/sergienko4/israeli-bank-scrapers/issues/63) ([#605](https://github.com/sergienko4/israeli-bank-scrapers/issues/605)) ([deb1328](https://github.com/sergienko4/israeli-bank-scrapers/commit/deb1328871af836379b82d5f2f58a0ea2b13a5b9))

## [8.7.3](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.7.2...v8.7.3) (2026-09-20)


### Bug Fixes

* cap cold SMS logins at one per run ([#583](https://github.com/sergienko4/israeli-bank-scrapers/issues/583)) ([5122711](https://github.com/sergienko4/israeli-bank-scrapers/commit/5122711bf2c1f4527cb2b80a667df3a61afe9e52))
* **ci:** survive npm publish-time scan delay ([#581](https://github.com/sergienko4/israeli-bank-scrapers/issues/581)) ([8e6b8db](https://github.com/sergienko4/israeli-bank-scrapers/commit/8e6b8db26457e81bbc602ce58ec45d35389146af))

## [8.7.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.7.1...v8.7.2) (2026-09-19)


### Bug Fixes

* **pipeline:** repair OneZero warm start ([#577](https://github.com/sergienko4/israeli-bank-scrapers/issues/577)) ([d56ef3f](https://github.com/sergienko4/israeli-bank-scrapers/commit/d56ef3f1d9aa988d40aa17871c0f70564c72efdb))

## [8.7.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.7.0...v8.7.1) (2026-09-11)


### Bug Fixes

* **ci:** restore skipped E2E Real gates ([#566](https://github.com/sergienko4/israeli-bank-scrapers/issues/566)) ([ca9cde8](https://github.com/sergienko4/israeli-bank-scrapers/commit/ca9cde82838d0aa97c96e2c44316f3355862caf4))
* **pepper:** skip account products the OSH resolver cannot serve ([#559](https://github.com/sergienko4/israeli-bank-scrapers/issues/559)) ([49a895d](https://github.com/sergienko4/israeli-bank-scrapers/commit/49a895de6ffec8d4f53dff9077e813c455fdde11))
* **pipeline:** close coverage review gaps ([#570](https://github.com/sergienko4/israeli-bank-scrapers/issues/570)) ([6b66eff](https://github.com/sergienko4/israeli-bank-scrapers/commit/6b66eff6887b81bd701c3f4a81e779fba9e56395))
* **pipeline:** expose window coverage evidence ([#569](https://github.com/sergienko4/israeli-bank-scrapers/issues/569)) ([4f40548](https://github.com/sergienko4/israeli-bank-scrapers/commit/4f4054890b450ac758552e6128fac69ccf2338b6))
* **pipeline:** make the published package work for consumers ([#561](https://github.com/sergienko4/israeli-bank-scrapers/issues/561)) ([f41853d](https://github.com/sergienko4/israeli-bank-scrapers/commit/f41853d7fc302ae9ec25789a590a3618a5f32e69))
* **pipeline:** make window dates calendar-safe ([#568](https://github.com/sergienko4/israeli-bank-scrapers/issues/568)) ([b812b35](https://github.com/sergienko4/israeli-bank-scrapers/commit/b812b3559c93672db6732b4ff8f91f7ac40a15b6))

## [8.7.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.10...v8.7.0) (2026-09-01)


### Features

* **pipeline:** warn on Legacy-only scraper options ([#542](https://github.com/sergienko4/israeli-bank-scrapers/issues/542)) ([bff63e7](https://github.com/sergienko4/israeli-bank-scrapers/commit/bff63e788896607428bbf04fe6d32e86d25ed70a))


### Bug Fixes

* **scrape:** resolve bank dates in the bank's own calendar ([#549](https://github.com/sergienko4/israeli-bank-scrapers/issues/549)) ([382feda](https://github.com/sergienko4/israeli-bank-scrapers/commit/382fedaf8d4c7959fb71184d6895d5c56335ace5))

## [8.6.10](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.9...v8.6.10) (2026-08-30)


### Bug Fixes

* **scrape:** sign outbound rows by direction code ([#536](https://github.com/sergienko4/israeli-bank-scrapers/issues/536)) ([ac25586](https://github.com/sergienko4/israeli-bank-scrapers/commit/ac255867054fabfd9c68314dfecebe023ec58cbe))

## [8.6.9](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.8...v8.6.9) (2026-08-29)


### Bug Fixes

* anchor CodeRabbit lib path filter to root ([#529](https://github.com/sergienko4/israeli-bank-scrapers/issues/529)) ([6893a3a](https://github.com/sergienko4/israeli-bank-scrapers/commit/6893a3aa893cec94ade2f7c8ca3a7af4f950618b))
* blind coverage rounds and a stale login URL ([#519](https://github.com/sergienko4/israeli-bank-scrapers/issues/519)) ([99f1bc8](https://github.com/sergienko4/israeli-bank-scrapers/commit/99f1bc8beb9b188d0fce26a061ea798dfcd27b47))
* **ci:** add a real public-API surface gate ([#512](https://github.com/sergienko4/israeli-bank-scrapers/issues/512)) ([58bdbfa](https://github.com/sergienko4/israeli-bank-scrapers/commit/58bdbfa08e637df21e71ef1e9ce06afff9d582a1))
* **ci:** decouple guardrails from typescript ([#524](https://github.com/sergienko4/israeli-bank-scrapers/issues/524)) ([c888503](https://github.com/sergienko4/israeli-bank-scrapers/commit/c8885030f20efa1dd2222d8f9e52aa230b4887cb))
* **fetch:** raise a WAF bounce as a typed block error ([#531](https://github.com/sergienko4/israeli-bank-scrapers/issues/531)) ([ce7b5b5](https://github.com/sergienko4/israeli-bank-scrapers/commit/ce7b5b5a7948eee0b1e83c5648703df941730b70))
* **frames:** give colliding iframes distinct ids ([#520](https://github.com/sergienko4/israeli-bank-scrapers/issues/520)) ([552558f](https://github.com/sergienko4/israeli-bank-scrapers/commit/552558fd6f6114358444477c9d0a0b51359673e4))
* **frames:** key iframes by identity, not position ([#521](https://github.com/sergienko4/israeli-bank-scrapers/issues/521)) ([8e0e3fb](https://github.com/sergienko4/israeli-bank-scrapers/commit/8e0e3fb1acf806adc106372315fc7de2b8d02c3e))
* **init:** fail on soft-404 landing documents ([#530](https://github.com/sergienko4/israeli-bank-scrapers/issues/530)) ([440f5a4](https://github.com/sergienko4/israeli-bank-scrapers/commit/440f5a4f00dec5bc4870645d2f9263fe57009910))
* **leumi:** emit FITID as the per-txn identifier ([#511](https://github.com/sergienko4/israeli-bank-scrapers/issues/511)) ([0e479dc](https://github.com/sergienko4/israeli-bank-scrapers/commit/0e479dc80635c3823c283d5581db95af0533bd23))
* **lint:** close Rule [#17](https://github.com/sergienko4/israeli-bank-scrapers/issues/17) guard coverage gaps ([#510](https://github.com/sergienko4/israeli-bank-scrapers/issues/510)) ([a26659d](https://github.com/sergienko4/israeli-bank-scrapers/commit/a26659df705e97ac33873d1150f5c98174fab6c2))
* **lint:** repair Playwright guard and remove layer inversion ([#495](https://github.com/sergienko4/israeli-bank-scrapers/issues/495)) ([3e2a907](https://github.com/sergienko4/israeli-bank-scrapers/commit/3e2a907df300ee1c7d661c23f64c7ecbdbebde12))
* recover from stalls, blank pages and field collisions ([#517](https://github.com/sergienko4/israeli-bank-scrapers/issues/517)) ([bc12382](https://github.com/sergienko4/israeli-bank-scrapers/commit/bc12382b2c4d8214e017853b6353270f653aaf46))
* **test:** keep serial suites out of unit pool ([#522](https://github.com/sergienko4/israeli-bank-scrapers/issues/522)) ([c72498e](https://github.com/sergienko4/israeli-bank-scrapers/commit/c72498e3d7b4835f86d8decbd461f48e074601d0))
* transaction integrity across seven scrapers (Phase 1) ([#516](https://github.com/sergienko4/israeli-bank-scrapers/issues/516)) ([28b4a70](https://github.com/sergienko4/israeli-bank-scrapers/commit/28b4a702c7b160810693e21f0863b28ddb8cfae3))

## [8.6.8](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.7...v8.6.8) (2026-08-22)


### Bug Fixes

* **init:** fail on terminal landing status; warm auth origins ([#493](https://github.com/sergienko4/israeli-bank-scrapers/issues/493)) ([8a3e764](https://github.com/sergienko4/israeli-bank-scrapers/commit/8a3e76404898cbc617bee8d9b5683c91e127e638))
* **pipeline:** stop silent transaction loss across all API-direct banks ([#491](https://github.com/sergienko4/israeli-bank-scrapers/issues/491)) ([5fa3f13](https://github.com/sergienko4/israeli-bank-scrapers/commit/5fa3f1318d86cfb6e716bfddb6a4c8b56973f733))

## [8.6.7](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.6...v8.6.7) (2026-08-19)


### Bug Fixes

* **ci:** accept mkdocs-mermaid2-plugin scorecard 2.9 (no newer release exists) ([#482](https://github.com/sergienko4/israeli-bank-scrapers/issues/482)) ([0052d98](https://github.com/sergienko4/israeli-bank-scrapers/commit/0052d98326c07cd127dcf97471276c9792230efa))
* **ci:** pin the CodeQL analysis category ([#471](https://github.com/sergienko4/israeli-bank-scrapers/issues/471)) ([e5a64ca](https://github.com/sergienko4/israeli-bank-scrapers/commit/e5a64ca282c4b3047a9e72a18ac8fc9960bfe5ff))
* **mapper:** card charges were recorded as income ([#483](https://github.com/sergienko4/israeli-bank-scrapers/issues/483)) ([84a72ac](https://github.com/sergienko4/israeli-bank-scrapers/commit/84a72ac1dc6a0d2777804a323caf23a12af2ba61))
* **mapper:** restore provider fields for all banks ([#484](https://github.com/sergienko4/israeli-bank-scrapers/issues/484)) ([d53d7ae](https://github.com/sergienko4/israeli-bank-scrapers/commit/d53d7ae540f8700ab2ffd2f05175d337d7abf639))

## [8.6.6](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.5...v8.6.6) (2026-08-10)


### Bug Fixes

* **deps:** drop stale js-yaml override, guard MkDocs 2.0 ([#457](https://github.com/sergienko4/israeli-bank-scrapers/issues/457)) ([9aa67a5](https://github.com/sergienko4/israeli-bank-scrapers/commit/9aa67a5ea6bbe52bea4232ac97aae66730c3bbd7))
* **onezero:** mTLS client cert + WAF-block retry-storm guard ([#466](https://github.com/sergienko4/israeli-bank-scrapers/issues/466)) ([b284f17](https://github.com/sergienko4/israeli-bank-scrapers/commit/b284f17a4e741406942894bec51fa9c5535ad5dc))

## [8.6.5](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.4...v8.6.5) (2026-08-08)


### Bug Fixes

* make the E2E-smoke matrix honest and required ([#454](https://github.com/sergienko4/israeli-bank-scrapers/issues/454)) ([2817e9f](https://github.com/sergienko4/israeli-bank-scrapers/commit/2817e9f8ae36ee193de834bb618ebeed35731ee9))
* PayBox API signing + wallet mapper, VisaCal init and OTP fixes ([#456](https://github.com/sergienko4/israeli-bank-scrapers/issues/456)) ([572fdb7](https://github.com/sergienko4/israeli-bank-scrapers/commit/572fdb7bd4471dceb466db9156ce7de78517812b))

## [8.6.4](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.3...v8.6.4) (2026-08-05)


### Bug Fixes

* close five retention leaks and add a memory regression gate ([#451](https://github.com/sergienko4/israeli-bank-scrapers/issues/451)) ([50124f6](https://github.com/sergienko4/israeli-bank-scrapers/commit/50124f6fd0f264534352571f594b5ff00ce61a46))
* **paybox:** repair duplicate and blank wallet rows ([#453](https://github.com/sergienko4/israeli-bank-scrapers/issues/453)) ([3d0208f](https://github.com/sergienko4/israeli-bank-scrapers/commit/3d0208f78dc49f2bb766cbe6852cb710224c038a))

## [8.6.3](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.2...v8.6.3) (2026-08-05)


### Bug Fixes

* **e2e-real:** retry a rejected Telegram OTP prompt ([#446](https://github.com/sergienko4/israeli-bank-scrapers/issues/446)) ([fc460e7](https://github.com/sergienko4/israeli-bank-scrapers/commit/fc460e75390673c164e74baeb14ebadf6b0d4c18))
* stop the scrape memory blow-up at its source ([#449](https://github.com/sergienko4/israeli-bank-scrapers/issues/449)) ([6e43abc](https://github.com/sergienko4/israeli-bank-scrapers/commit/6e43abc3d7512f44300f2b56d49676d99f674786))

## [8.6.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.1...v8.6.2) (2026-08-03)


### Bug Fixes

* **pipeline:** stop popup probe closing login UI ([#440](https://github.com/sergienko4/israeli-bank-scrapers/issues/440)) ([5c398c0](https://github.com/sergienko4/israeli-bank-scrapers/commit/5c398c0a8d3b6cc4161585dd0aa08bc8caf3d780))

## [8.6.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.6.0...v8.6.1) (2026-07-29)


### Bug Fixes

* **pipeline:** make VisaCal and Max scrapers green ([#434](https://github.com/sergienko4/israeli-bank-scrapers/issues/434)) ([bcb420c](https://github.com/sergienko4/israeli-bank-scrapers/commit/bcb420c69376ec86ee15d87727205bd081983882))

## [8.6.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.5.0...v8.6.0) (2026-07-07)


### Features

* **ci:** add acyclic-dependencies cycle gate (decoupling, measured) ([#359](https://github.com/sergienko4/israeli-bank-scrapers/issues/359)) ([ddecdd5](https://github.com/sergienko4/israeli-bank-scrapers/commit/ddecdd5fd277638ca4b7890d269ba410ffb6b306))
* **ci:** guard cycle baseline against widening ([#380](https://github.com/sergienko4/israeli-bank-scrapers/issues/380)) ([6adcfb8](https://github.com/sergienko4/israeli-bank-scrapers/commit/6adcfb86909e1a8d62f13b6a76f969c04a8b036f))
* **init:** add network forensics to executeNavigateToBank failures ([#288](https://github.com/sergienko4/israeli-bank-scrapers/issues/288)) ([b75dab0](https://github.com/sergienko4/israeli-bank-scrapers/commit/b75dab036d3a041f8451bd99c30f331f879084fe))
* **integration:** close cross-bank mirror gap for AMEX + Beinleumi + ship visaCal harvester hydration wait ([#335](https://github.com/sergienko4/israeli-bank-scrapers/issues/335)) ([8c15a73](https://github.com/sergienko4/israeli-bank-scrapers/commit/8c15a7392706869d4fa995e989cb5fdfd8549ec3))
* **integration:** hard gate — Mode A static + Mode B mirror, all pipeline banks ([#307](https://github.com/sergienko4/israeli-bank-scrapers/issues/307), [#309](https://github.com/sergienko4/israeli-bank-scrapers/issues/309)) ([#310](https://github.com/sergienko4/israeli-bank-scrapers/issues/310)) ([53ac33e](https://github.com/sergienko4/israeli-bank-scrapers/commit/53ac33edd66798aa7c134dfd101b3a3cfee8055d))
* **integration:** Phase 11 AMEX Mode A + Mode B coverage — 4th bank complete ([#331](https://github.com/sergienko4/israeli-bank-scrapers/issues/331)) ([5662f1d](https://github.com/sergienko4/israeli-bank-scrapers/commit/5662f1dbd2182c660f89138b15c36432c2b38327))
* **integration:** Phase 11 Beinleumi Mode A + Mode B SIMULATOR coverage — 7th bank, FIRST OTP-gated ([#334](https://github.com/sergienko4/israeli-bank-scrapers/issues/334)) ([5bf5354](https://github.com/sergienko4/israeli-bank-scrapers/commit/5bf5354c82923d79c9a3964e34a39dc9a7761de5))
* **integration:** Phase 11 Discount Mode A static drive (PR-3 of 4) ([#321](https://github.com/sergienko4/israeli-bank-scrapers/issues/321)) ([0109d3c](https://github.com/sergienko4/israeli-bank-scrapers/commit/0109d3c52d6ad6485cdc4d301cabac5ffed9ecc3))
* **integration:** Phase 11 Discount Mode B SIMULATOR drive — 1st bank Mode B coverage ([#322](https://github.com/sergienko4/israeli-bank-scrapers/issues/322)) ([1dde373](https://github.com/sergienko4/israeli-bank-scrapers/commit/1dde373eb7d6cabf90ec8342e323ca19ac9dead9))
* **integration:** Phase 11 Hapoalim Mode A + Mode B SIMULATOR coverage — 2nd bank complete ([#328](https://github.com/sergienko4/israeli-bank-scrapers/issues/328)) ([06ad9e3](https://github.com/sergienko4/israeli-bank-scrapers/commit/06ad9e3c8725fe34c1ee69883dc31bb29a8f47cb))
* **integration:** Phase 11 MAX Mode A + Mode B SIMULATOR coverage — 5th bank complete ([7c7109f](https://github.com/sergienko4/israeli-bank-scrapers/commit/7c7109f90e479499b7ba030aee21cbd65f0afd63))
* **integration:** Phase 11 VisaCal Mode A + Mode B coverage — 6th bank complete ([#333](https://github.com/sergienko4/israeli-bank-scrapers/issues/333)) ([c035658](https://github.com/sergienko4/israeli-bank-scrapers/commit/c035658d66cfb4cc04686ed600b53576705be093))
* **isracard:** scrub production card+account PII + Phase-11 Mode A/B coverage ([#330](https://github.com/sergienko4/israeli-bank-scrapers/issues/330)) ([e9a0b34](https://github.com/sergienko4/israeli-bank-scrapers/commit/e9a0b34079563fc85d0aed086a789938b799336e))
* **leumi:** migrate Bank Leumi onto the declarative Pipeline ([#381](https://github.com/sergienko4/israeli-bank-scrapers/issues/381)) ([9e39ed7](https://github.com/sergienko4/israeli-bank-scrapers/commit/9e39ed7278e094b04a13ff869831ade19f548a37))
* **pipeline:** config-driven balance-resolve + required balanceKind (FIBI bulk-seed fix) ([#382](https://github.com/sergienko4/israeli-bank-scrapers/issues/382)) ([40fb4c0](https://github.com/sergienko4/israeli-bank-scrapers/commit/40fb4c06c40b36d2f8e85b7024c1310f0c73ca72))
* **pipeline:** generic background WAF challenge interceptor (hCaptcha/Turnstile checkbox auto-solve) ([#282](https://github.com/sergienko4/israeli-bank-scrapers/issues/282)) ([7d52e9f](https://github.com/sergienko4/israeli-bank-scrapers/commit/7d52e9ffcb573b8dfbb941b0749c5764eb872618))
* **pipeline:** hard-model post-auth for browser banks ([#404](https://github.com/sergienko4/israeli-bank-scrapers/issues/404)) ([84aba50](https://github.com/sergienko4/israeli-bank-scrapers/commit/84aba50918c4dcc8bf175fe727150ce30cae3860))
* **test:** Phase 7.5 — unskip 13 e2e-mocked tests + purge MOCK_MODE prod code ([#304](https://github.com/sergienko4/israeli-bank-scrapers/issues/304)) ([5f865c2](https://github.com/sergienko4/israeli-bank-scrapers/commit/5f865c2a502498b5776e5621cb9100815276b3a4))
* **yahav:** migrate Bank Yahav to the pipeline (BaNCS Digital) ([#403](https://github.com/sergienko4/israeli-bank-scrapers/issues/403)) ([728b7a1](https://github.com/sergienko4/israeli-bank-scrapers/commit/728b7a1fde33a4ace5898eccfc9f93ae0f9b0347))


### Bug Fixes

* **ci:** exempt bot PRs from §10 body-section check ([#287](https://github.com/sergienko4/israeli-bank-scrapers/issues/287)) ([42f4dba](https://github.com/sergienko4/israeli-bank-scrapers/commit/42f4dba91522d87055125da6da43cb6694def636))
* **deps:** pin playwright-core to 1.59.x + validate dep PRs in CI ([#357](https://github.com/sergienko4/israeli-bank-scrapers/issues/357)) ([0a6b6e2](https://github.com/sergienko4/israeli-bank-scrapers/commit/0a6b6e22b939e0108b7d1f36912f56a2dce34148))
* **harvest:** update isracard recipe URL — login form moved to /personalarea/Login/ ([#329](https://github.com/sergienko4/israeli-bank-scrapers/issues/329)) ([1863aad](https://github.com/sergienko4/israeli-bank-scrapers/commit/1863aad526be3827f13187a7c9b1ee9aefdd452f))
* **home:** recover from client-side crash on home discovery ([#347](https://github.com/sergienko4/israeli-bank-scrapers/issues/347)) ([4ceb652](https://github.com/sergienko4/israeli-bank-scrapers/commit/4ceb652f2131f0b68c2460dc1569d055489f354e))
* **metadata:** restore sergienko4 in metadata files after filter-repo over-scrub ([#319](https://github.com/sergienko4/israeli-bank-scrapers/issues/319)) ([238ced1](https://github.com/sergienko4/israeli-bank-scrapers/commit/238ced1fd943e778df3eb7505112ecfd4af23ebb))
* **pipeline:** login auth-confirm + account-resolve/dashboard latent bugs ([#389](https://github.com/sergienko4/israeli-bank-scrapers/issues/389)) ([a8ce432](https://github.com/sergienko4/israeli-bank-scrapers/commit/a8ce4326d076337f0a609b4653224a805bd76ebd))
* **scrape:** fetch full range for Yahav accounts ([#405](https://github.com/sergienko4/israeli-bank-scrapers/issues/405)) ([6a4c6ac](https://github.com/sergienko4/israeli-bank-scrapers/commit/6a4c6acc2e9f6a1ee2d8df79d11023472bb3fdde))
* **security:** redact maps API keys in fixtures ([#391](https://github.com/sergienko4/israeli-bank-scrapers/issues/391)) ([7778f8b](https://github.com/sergienko4/israeli-bank-scrapers/commit/7778f8ba9eea6c00bc606154b0db2060ae8780f9))
* use URL.canParse in login forensic trace ([#394](https://github.com/sergienko4/israeli-bank-scrapers/issues/394)) ([06967ae](https://github.com/sergienko4/israeli-bank-scrapers/commit/06967ae15b2f8591603e98ba408ca2c17f3385f6))

## [8.5.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.4.0...v8.5.0) (2026-07-05)


### Features

* **ci:** add acyclic-dependencies cycle gate (decoupling, measured) ([#359](https://github.com/sergienko4/israeli-bank-scrapers/issues/359)) ([52cf5f3](https://github.com/sergienko4/israeli-bank-scrapers/commit/52cf5f38282a708686c71f955cf4e44133559418))
* **ci:** guard cycle baseline against widening ([#380](https://github.com/sergienko4/israeli-bank-scrapers/issues/380)) ([d0410b2](https://github.com/sergienko4/israeli-bank-scrapers/commit/d0410b2d6321574d1258acada14249c7bfb6fd8d))
* **init:** add network forensics to executeNavigateToBank failures ([#288](https://github.com/sergienko4/israeli-bank-scrapers/issues/288)) ([ca5f209](https://github.com/sergienko4/israeli-bank-scrapers/commit/ca5f209353a9399205be5b6b3014e04eda3794ec))
* **integration:** close cross-bank mirror gap for AMEX + Beinleumi + ship visaCal harvester hydration wait ([#335](https://github.com/sergienko4/israeli-bank-scrapers/issues/335)) ([c3e9d75](https://github.com/sergienko4/israeli-bank-scrapers/commit/c3e9d7539d370186a4bbe5c5082769105e13b502))
* **integration:** hard gate — Mode A static + Mode B mirror, all pipeline banks ([#307](https://github.com/sergienko4/israeli-bank-scrapers/issues/307), [#309](https://github.com/sergienko4/israeli-bank-scrapers/issues/309)) ([#310](https://github.com/sergienko4/israeli-bank-scrapers/issues/310)) ([0e4e702](https://github.com/sergienko4/israeli-bank-scrapers/commit/0e4e702f1162f118f47a66cd9335a135908bb8bc))
* **integration:** Phase 11 AMEX Mode A + Mode B coverage — 4th bank complete ([#331](https://github.com/sergienko4/israeli-bank-scrapers/issues/331)) ([23f4750](https://github.com/sergienko4/israeli-bank-scrapers/commit/23f4750c04cb20a772bc2efe68de62de8f8ed595))
* **integration:** Phase 11 Beinleumi Mode A + Mode B SIMULATOR coverage — 7th bank, FIRST OTP-gated ([#334](https://github.com/sergienko4/israeli-bank-scrapers/issues/334)) ([8f455b1](https://github.com/sergienko4/israeli-bank-scrapers/commit/8f455b140b7e5bc90a9a2169760676e129d7a40b))
* **integration:** Phase 11 Discount Mode A static drive (PR-3 of 4) ([#321](https://github.com/sergienko4/israeli-bank-scrapers/issues/321)) ([9b941c4](https://github.com/sergienko4/israeli-bank-scrapers/commit/9b941c42203709924810b9d5d6fd3692c60aa50a))
* **integration:** Phase 11 Discount Mode B SIMULATOR drive — 1st bank Mode B coverage ([#322](https://github.com/sergienko4/israeli-bank-scrapers/issues/322)) ([5b1c522](https://github.com/sergienko4/israeli-bank-scrapers/commit/5b1c5225e4b31a99909c8d8495d38546c4be09f7))
* **integration:** Phase 11 Hapoalim Mode A + Mode B SIMULATOR coverage — 2nd bank complete ([#328](https://github.com/sergienko4/israeli-bank-scrapers/issues/328)) ([cde5319](https://github.com/sergienko4/israeli-bank-scrapers/commit/cde5319afc71826494592eb7eb82faa164e4a766))
* **integration:** Phase 11 MAX Mode A + Mode B SIMULATOR coverage — 5th bank complete ([9586261](https://github.com/sergienko4/israeli-bank-scrapers/commit/95862616c520802d0539be1f4af3a7bd060fbb76))
* **integration:** Phase 11 VisaCal Mode A + Mode B coverage — 6th bank complete ([#333](https://github.com/sergienko4/israeli-bank-scrapers/issues/333)) ([74bc733](https://github.com/sergienko4/israeli-bank-scrapers/commit/74bc733eafe2813373ce6e5f5eadc569e48c5409))
* **isracard:** scrub production card+account PII + Phase-11 Mode A/B coverage ([#330](https://github.com/sergienko4/israeli-bank-scrapers/issues/330)) ([2f9b1d5](https://github.com/sergienko4/israeli-bank-scrapers/commit/2f9b1d5ceec35af218e76f850f52ec1b685055d6))
* **leumi:** migrate Bank Leumi onto the declarative Pipeline ([#381](https://github.com/sergienko4/israeli-bank-scrapers/issues/381)) ([b130172](https://github.com/sergienko4/israeli-bank-scrapers/commit/b1301722be5d17e7508cd8fff50ff9fdfef522dc))
* **pipeline:** config-driven balance-resolve + required balanceKind (FIBI bulk-seed fix) ([#382](https://github.com/sergienko4/israeli-bank-scrapers/issues/382)) ([aa98f06](https://github.com/sergienko4/israeli-bank-scrapers/commit/aa98f06d04fab703132f66bbe316c5d699393f28))
* **pipeline:** generic background WAF challenge interceptor (hCaptcha/Turnstile checkbox auto-solve) ([#282](https://github.com/sergienko4/israeli-bank-scrapers/issues/282)) ([97ca135](https://github.com/sergienko4/israeli-bank-scrapers/commit/97ca1353510f49657a717a76309ba90c33a39a33))
* **test:** Phase 7.5 — unskip 13 e2e-mocked tests + purge MOCK_MODE prod code ([#304](https://github.com/sergienko4/israeli-bank-scrapers/issues/304)) ([d68c966](https://github.com/sergienko4/israeli-bank-scrapers/commit/d68c966e2d02dfbb11c64e4e7ea0a56f0e8fe864))
* **yahav:** migrate Bank Yahav to the pipeline (BaNCS Digital) ([#403](https://github.com/sergienko4/israeli-bank-scrapers/issues/403)) ([86809c5](https://github.com/sergienko4/israeli-bank-scrapers/commit/86809c5403da8861fc30c1a60b38c26ba5273e9c))


### Bug Fixes

* **ci:** exempt bot PRs from §10 body-section check ([#287](https://github.com/sergienko4/israeli-bank-scrapers/issues/287)) ([6699af2](https://github.com/sergienko4/israeli-bank-scrapers/commit/6699af250408cdd33a97669e4751a1ac66e32142))
* **deps:** pin playwright-core to 1.59.x + validate dep PRs in CI ([#357](https://github.com/sergienko4/israeli-bank-scrapers/issues/357)) ([f66b8ff](https://github.com/sergienko4/israeli-bank-scrapers/commit/f66b8ffacb71cebcf4df76604a70ce1b773821f6))
* **harvest:** update isracard recipe URL — login form moved to /personalarea/Login/ ([#329](https://github.com/sergienko4/israeli-bank-scrapers/issues/329)) ([c0d858d](https://github.com/sergienko4/israeli-bank-scrapers/commit/c0d858d639c3230adb149db632a2137c8487e685))
* **home:** recover from client-side crash on home discovery ([#347](https://github.com/sergienko4/israeli-bank-scrapers/issues/347)) ([0fa3003](https://github.com/sergienko4/israeli-bank-scrapers/commit/0fa300312bcc443808978600486c4bd95d650e71))
* **metadata:** restore sergienko4 in metadata files after filter-repo over-scrub ([#319](https://github.com/sergienko4/israeli-bank-scrapers/issues/319)) ([2d61883](https://github.com/sergienko4/israeli-bank-scrapers/commit/2d6188319d677e8a613853f6cd1a32f365fd22f3))
* **pipeline:** login auth-confirm + account-resolve/dashboard latent bugs ([#389](https://github.com/sergienko4/israeli-bank-scrapers/issues/389)) ([6073d36](https://github.com/sergienko4/israeli-bank-scrapers/commit/6073d36e8c2de858606e4d41335d45e2e79365e0))
* **scrape:** fetch full range for Yahav accounts ([#405](https://github.com/sergienko4/israeli-bank-scrapers/issues/405)) ([8b7107a](https://github.com/sergienko4/israeli-bank-scrapers/commit/8b7107a881067c1a3772465ff02fcb58f5ffb8c8))
* **security:** redact maps API keys in fixtures ([#391](https://github.com/sergienko4/israeli-bank-scrapers/issues/391)) ([b2dbdd8](https://github.com/sergienko4/israeli-bank-scrapers/commit/b2dbdd8dbf54060466ce0aa507bb0c774c0a38c9))
* use URL.canParse in login forensic trace ([#394](https://github.com/sergienko4/israeli-bank-scrapers/issues/394)) ([1bc845b](https://github.com/sergienko4/israeli-bank-scrapers/commit/1bc845bb2dcc6ac858cbfa096cb7f377f841c9c8))

## [8.4.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.3.2...v8.4.0) (2026-05-28)


### Features

* **paybox:** onboard PayBox via api-direct unified primitives ([#261](https://github.com/sergienko4/israeli-bank-scrapers/issues/261)) ([c911add](https://github.com/sergienko4/israeli-bank-scrapers/commit/c911add65254943e701c50b5f5f1079abb3b2fbc))


### Bug Fixes

* **balance-resolve:** v6 single-phase ownership + mkdocs docs site ([#264](https://github.com/sergienko4/israeli-bank-scrapers/issues/264)) ([b0ea82b](https://github.com/sergienko4/israeli-bank-scrapers/commit/b0ea82b318c00f52d620dd71d56e2604ae008cdd))
* **ci:** drop deprecated --exclude-mail from Lychee args ([#270](https://github.com/sergienko4/israeli-bank-scrapers/issues/270)) ([4e25ab3](https://github.com/sergienko4/israeli-bank-scrapers/commit/4e25ab333e5cb360fb71776fcbfc4e33256715b6))

## [8.3.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.3.1...v8.3.2) (2026-05-21)


### Bug Fixes

* **ci:** grant contents:write to auto-merge job ([#255](https://github.com/sergienko4/israeli-bank-scrapers/issues/255)) ([2a079c0](https://github.com/sergienko4/israeli-bank-scrapers/commit/2a079c061d6f3fedc5dbb1698a0552e692e36ce4))
* resolve 21 security & quality findings + recurrence guards ([#248](https://github.com/sergienko4/israeli-bank-scrapers/issues/248)) ([bf53b90](https://github.com/sergienko4/israeli-bank-scrapers/commit/bf53b906e94e0e9ff43fbc1fe811b255d16ce3c5))

## [8.3.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.3.0...v8.3.1) (2026-05-20)


### Bug Fixes

* **onezero:** Camoufox-backed identity transport + version flow ([#243](https://github.com/sergienko4/israeli-bank-scrapers/issues/243)) ([c033572](https://github.com/sergienko4/israeli-bank-scrapers/commit/c03357296c6b582e267893b8dca2411c87fed6a1))

## [8.3.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.2.1...v8.3.0) (2026-05-19)


### Features

* pipeline architecture — Strategy, Builder, Mediator, Result Patterns ([#175](https://github.com/sergienko4/israeli-bank-scrapers/issues/175)) ([4d1addd](https://github.com/sergienko4/israeli-bank-scrapers/commit/4d1addd23a5f7dec8dd7672bb7e711c7b7f4e553))
* **pipeline:** architecture v2 — real-bank E2E green + PII redaction ([#206](https://github.com/sergienko4/israeli-bank-scrapers/issues/206)) ([60b4913](https://github.com/sergienko4/israeli-bank-scrapers/commit/60b49133adeaf085f4a0aef59509e04c2f5ae427))
* **pipeline:** cross-bank factory + OTP-FILL seal + HOME fix ([#218](https://github.com/sergienko4/israeli-bank-scrapers/issues/218)) ([9a62261](https://github.com/sergienko4/israeli-bank-scrapers/commit/9a622619909c82077259f6c1061ba87fc25f89f5))
* **pipeline:** introduce AUTH-DISCOVERY phase + 100% phase isolation ([#216](https://github.com/sergienko4/israeli-bank-scrapers/issues/216)) ([915b130](https://github.com/sergienko4/israeli-bank-scrapers/commit/915b1306a3b06080a2668c645b699e327b41fde6))
* **pipeline:** M2 — phase isolation + scope-bound LOGIN.POST + cross-bank factory ([#217](https://github.com/sergienko4/israeli-bank-scrapers/issues/217)) ([e0d32f4](https://github.com/sergienko4/israeli-bank-scrapers/commit/e0d32f4c60896ff25c93fbe12effe3e740c6cb93))
* **pipeline:** M4 OTP-TRIGGER seal + dom-ready-everywhere architecture (8 PRs) ([#221](https://github.com/sergienko4/israeli-bank-scrapers/issues/221)) ([8791375](https://github.com/sergienko4/israeli-bank-scrapers/commit/8791375175d6e90287c29211408b72b6ff100ecb))
* **pipeline:** seal per-phase ownership — ACCOUNT-RESOLVE / DASHBOARD / TXN ([#211](https://github.com/sergienko4/israeli-bank-scrapers/issues/211)) ([5d62681](https://github.com/sergienko4/israeli-bank-scrapers/commit/5d62681e9172e670181c62b413a68218b59e7822))
* qodo failover review (fires when CodeRabbit rate-limits) ([#231](https://github.com/sergienko4/israeli-bank-scrapers/issues/231)) ([109953e](https://github.com/sergienko4/israeli-bank-scrapers/commit/109953e71ea27db7c907fecd5af35f3719bee431))
* **test:** Phase H — complete cross-bank test architecture ([#232](https://github.com/sergienko4/israeli-bank-scrapers/issues/232)) ([6062de7](https://github.com/sergienko4/israeli-bank-scrapers/commit/6062de7a1c2a3ee714d4d42dabdf46fadd1b31fe))
* **test:** Telegram OTP delivery + scorecard fix + pre-commit hook parallel/cache ([#215](https://github.com/sergienko4/israeli-bank-scrapers/issues/215)) ([bb0f447](https://github.com/sergienko4/israeli-bank-scrapers/commit/bb0f4475b925b5ba34237018464e1756513ef038))
* unified Pipeline architecture (Step 1-2 — types, executor, builder) ([#171](https://github.com/sergienko4/israeli-bank-scrapers/issues/171)) ([01a05d9](https://github.com/sergienko4/israeli-bank-scrapers/commit/01a05d9e3190860e8e6e9e7b6e42542638dc9229))


### Bug Fixes

* M4.F4 audit label + Docker CI-mirror scaffold ([#225](https://github.com/sergienko4/israeli-bank-scrapers/issues/225)) ([052118a](https://github.com/sergienko4/israeli-bank-scrapers/commit/052118a8c0e659eb130b19891967a2243b12699f))
* **scrape+ci:** cross-bank billing-cycle + dedup + CI hardening ([#227](https://github.com/sergienko4/israeli-bank-scrapers/issues/227)) ([cbd588d](https://github.com/sergienko4/israeli-bank-scrapers/commit/cbd588d313492dbaf737092b21907817cfd4a500))
* **scrape+ci:** release-blocker data-integrity ([cbd588d](https://github.com/sergienko4/israeli-bank-scrapers/commit/cbd588d313492dbaf737092b21907817cfd4a500))
* **security:** redact bank errorMessage in logs + ESLint guard (CodeQL [#28](https://github.com/sergienko4/israeli-bank-scrapers/issues/28)) ([#233](https://github.com/sergienko4/israeli-bank-scrapers/issues/233)) ([3bdd6ac](https://github.com/sergienko4/israeli-bank-scrapers/commit/3bdd6ac74856b6530f3d354cf7011aa98ef3cb0f))
* **telegram:** non-destructive getUpdates offset=0 ([#226](https://github.com/sergienko4/israeli-bank-scrapers/issues/226)) ([915773c](https://github.com/sergienko4/israeli-bank-scrapers/commit/915773c4e76d2fb20b958774fa3586ceaacac6af))


### Performance Improvements

* **pipeline:** TIMING mission - cut wait ceilings + fail-loud refinements ([#220](https://github.com/sergienko4/israeli-bank-scrapers/issues/220)) ([991ad98](https://github.com/sergienko4/israeli-bank-scrapers/commit/991ad9873abd9536fb638b521ff6249ce210628f))

## [8.2.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.2.0...v8.2.1) (2026-03-17)


### Bug Fixes

* replace CSS/ID selectors with visible Hebrew text ([#168](https://github.com/sergienko4/israeli-bank-scrapers/issues/168)) ([dc87d2b](https://github.com/sergienko4/israeli-bank-scrapers/commit/dc87d2bbac1f226b143f618a3d155dfe0187b239))

## [8.2.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.1.0...v8.2.0) (2026-03-16)


### Features

* add SonarCloud static analysis workflow ([#160](https://github.com/sergienko4/israeli-bank-scrapers/issues/160)) ([3bf3c43](https://github.com/sergienko4/israeli-bank-scrapers/commit/3bf3c43e69af745e8d86d54c5ebb6eeec31d44db))


### Bug Fixes

* replace Max CSS ID selectors with visible Hebrew text ([#163](https://github.com/sergienko4/israeli-bank-scrapers/issues/163)) ([ad2e14a](https://github.com/sergienko4/israeli-bank-scrapers/commit/ad2e14a786fc71d874cc954ee02de404bca36e71))

## [8.1.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.6...v8.1.0) (2026-03-14)


### Features

* add integration test framework with 18 tests for 6 scrapers ([#158](https://github.com/sergienko4/israeli-bank-scrapers/issues/158)) ([a6a4dfe](https://github.com/sergienko4/israeli-bank-scrapers/commit/a6a4dfe451cf4e8b894568c8d4affbaedc728b26))

## [8.0.6](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.5...v8.0.6) (2026-03-14)


### Bug Fixes

* harden CI/CD — timeouts, reliability, consolidate 10 jobs into 2 ([#154](https://github.com/sergienko4/israeli-bank-scrapers/issues/154)) ([cb6d573](https://github.com/sergienko4/israeli-bank-scrapers/commit/cb6d5739cb8315c2c0194a12cb5880ec0e15f3d8))

## [8.0.5](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.4...v8.0.5) (2026-03-13)


### Bug Fixes

* eliminate silent errors and improve log readability ([#148](https://github.com/sergienko4/israeli-bank-scrapers/issues/148)) ([b1581cb](https://github.com/sergienko4/israeli-bank-scrapers/commit/b1581cbb14bff93ce0ef2a7b4068e1950c5cbeb4))
* handle Max tree-version homepage login flow ([#150](https://github.com/sergienko4/israeli-bank-scrapers/issues/150)) ([aaac1cb](https://github.com/sergienko4/israeli-bank-scrapers/commit/aaac1cb27ca9ad5c8d180b96f676dd3c0c879534))
* move Node 24 env var to top-level in release-please workflow ([#147](https://github.com/sergienko4/israeli-bank-scrapers/issues/147)) ([a091831](https://github.com/sergienko4/israeli-bank-scrapers/commit/a09183170f2ef1ce7805967b251a35b55a013792))
* opt into Node.js 24 for all CI workflows ([#145](https://github.com/sergienko4/israeli-bank-scrapers/issues/145)) ([b96a0ad](https://github.com/sergienko4/israeli-bank-scrapers/commit/b96a0ad632be485241b567c5dbd91e0db2f73bf1))
* switch to allow-licenses allowlist + fix flatted vulnerability ([#151](https://github.com/sergienko4/israeli-bank-scrapers/issues/151)) ([fbceb9d](https://github.com/sergienko4/israeli-bank-scrapers/commit/fbceb9dba92e180738d93a887bc1795b5490ef61))

## [8.0.4](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.3...v8.0.4) (2026-03-12)


### Bug Fixes

* add bank name to all scraper log lines for CI readability ([#143](https://github.com/sergienko4/israeli-bank-scrapers/issues/143)) ([2f4fb87](https://github.com/sergienko4/israeli-bank-scrapers/commit/2f4fb87a8374fd6f1d207c5f64efb31c341a0d46))
* opt into Node.js 24 for release-please action ([#140](https://github.com/sergienko4/israeli-bank-scrapers/issues/140)) ([f03e3a5](https://github.com/sergienko4/israeli-bank-scrapers/commit/f03e3a5ae4ac7ec76cba3fd1153b6459632185b0))
* switch VisaCal API calls from native fetch to browser-context fetch ([#144](https://github.com/sergienko4/israeli-bank-scrapers/issues/144)) ([a18f40a](https://github.com/sergienko4/israeli-bank-scrapers/commit/a18f40ac79aa3148c76fdf60aa248ff26ba29c82))

## [8.0.3](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.2...v8.0.3) (2026-03-12)


### Bug Fixes

* add OTP confirm flow for Beinleumi group banks ([#136](https://github.com/sergienko4/israeli-bank-scrapers/issues/136)) ([a01866e](https://github.com/sergienko4/israeli-bank-scrapers/commit/a01866e913a47ed96e2a461f1a2b2c20df4a7b41))

## [8.0.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.1...v8.0.2) (2026-03-11)


### Bug Fixes

* opt into Node.js 24 for GitHub Pages actions ([#132](https://github.com/sergienko4/israeli-bank-scrapers/issues/132)) ([d222c8a](https://github.com/sergienko4/israeli-bank-scrapers/commit/d222c8aac35dda4240e91538557e5bb7ca169f74))
* restrict GITHUB_TOKEN permissions per OSSF Scorecard ([#134](https://github.com/sergienko4/israeli-bank-scrapers/issues/134)) ([35b9f0b](https://github.com/sergienko4/israeli-bank-scrapers/commit/35b9f0bbbc70b8c9c632dfa7aa71de55199f3620))

## [8.0.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v8.0.0...v8.0.1) (2026-03-11)


### Bug Fixes

* add CodeQL security analysis workflow ([#128](https://github.com/sergienko4/israeli-bank-scrapers/issues/128)) ([66e59e8](https://github.com/sergienko4/israeli-bank-scrapers/commit/66e59e84b702a57f7687204466ee00e8a5c3230e))
* move CodeQL to standalone workflow + skip hook for non-code changes ([#130](https://github.com/sergienko4/israeli-bank-scrapers/issues/130)) ([84c6415](https://github.com/sergienko4/israeli-bank-scrapers/commit/84c6415102c09a8fabc0a3bfc02328b3d3ce356e))
* rewrite README with balanced layout, doctoc TOC, and all-contributors ([#127](https://github.com/sergienko4/israeli-bank-scrapers/issues/127)) ([56be12c](https://github.com/sergienko4/israeli-bank-scrapers/commit/56be12ccc6dcb1546b7a35bb5281653a3814653e))
* skip Camoufox fetch when cached, avoid GitHub API rate limits ([#131](https://github.com/sergienko4/israeli-bank-scrapers/issues/131)) ([ed1745d](https://github.com/sergienko4/israeli-bank-scrapers/commit/ed1745db9e29791d263a6f3cbe87cc125280d440))

## [8.0.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.10.0...v8.0.0) (2026-03-10)


### ⚠ BREAKING CHANGES

* All interfaces renamed with I-prefix (e.g., Transaction → ITransaction, ScraperScrapingResult → IScraperScrapingResult). Public API callback types use LifecyclePromise instead of void. fetchGetWithinPage/fetchPostWithinPage return Nullable<TResult> instead of TResult.

### Features

* strict ESLint config with JSDoc, I-prefix, architectural bans ([#119](https://github.com/sergienko4/israeli-bank-scrapers/issues/119)) ([becfecf](https://github.com/sergienko4/israeli-bank-scrapers/commit/becfecfead80edf1cc9fb8b5f27737843e8691b3))
* textContent selector + form-anchor + Max single-flow refactor ([#124](https://github.com/sergienko4/israeli-bank-scrapers/issues/124)) ([f8bbfff](https://github.com/sergienko4/israeli-bank-scrapers/commit/f8bbfff27de362e588f82c95dc39dfa7d8419902))


### Bug Fixes

* add backward-compatible type aliases for v7.x consumers ([#121](https://github.com/sergienko4/israeli-bank-scrapers/issues/121)) ([842a8a4](https://github.com/sergienko4/israeli-bank-scrapers/commit/842a8a438bb544563d120f71a31535769cb354b9))
* add diagnostic logging to Max postAction + increase timeout to 60s ([#125](https://github.com/sergienko4/israeli-bank-scrapers/issues/125)) ([442efd6](https://github.com/sergienko4/israeli-bank-scrapers/commit/442efd6778b6ebfcd174651612db2188e2587359))

## [7.10.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.9.0...v7.10.0) (2026-03-08)


### Features

* add login chain logging with PII-safe result summary ([#110](https://github.com/sergienko4/israeli-bank-scrapers/issues/110)) ([2ef55ba](https://github.com/sergienko4/israeli-bank-scrapers/commit/2ef55ba34c106c67a017338a7d10beb230c4fab4))
* enhance SelectorResolver with label-text-first field resolution ([#113](https://github.com/sergienko4/israeli-bank-scrapers/issues/113)) ([7ad2ccd](https://github.com/sergienko4/israeli-bank-scrapers/commit/7ad2ccd2010ec1e5b133a557dc3f34dc73588877))
* remove all CSS selectors from login fields — visible text first ([#115](https://github.com/sergienko4/israeli-bank-scrapers/issues/115)) ([476cf8e](https://github.com/sergienko4/israeli-bank-scrapers/commit/476cf8e87f8a2cee58dfffab0832b932a7fe56c3))


### Bug Fixes

* pre-commit hook runs full lint (same as CI) ([#112](https://github.com/sergienko4/israeli-bank-scrapers/issues/112)) ([4397af7](https://github.com/sergienko4/israeli-bank-scrapers/commit/4397af7e5feb8f3d74b8cc99a64a61877fff8d9a))

## [7.9.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.8.1...v7.9.0) (2026-03-08)


### Features

* replace playwright-extra+stealth with @hieutran094/camoufox-js ([#107](https://github.com/sergienko4/israeli-bank-scrapers/issues/107)) ([f5a340c](https://github.com/sergienko4/israeli-bank-scrapers/commit/f5a340cce03eebc79a9acd70698b03e82dbbf51a))

## [7.8.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.8.0...v7.8.1) (2026-03-04)


### Bug Fixes

* handle Max second-login ID verification step (Flow B) ([#102](https://github.com/sergienko4/israeli-bank-scrapers/issues/102)) ([0995ff3](https://github.com/sergienko4/israeli-bank-scrapers/commit/0995ff315dcd13fb692885f29c4c13cf8e82684d))

## [7.8.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.7.0...v7.8.0) (2026-03-03)


### Features

* ESLint strict + SelectorResolver dashboard + VisaCal & Beinleumi fixes ([#96](https://github.com/sergienko4/israeli-bank-scrapers/issues/96)) ([e367712](https://github.com/sergienko4/israeli-bank-scrapers/commit/e3677124f6fbd678f709671fdf9feac64bbe1fda))

## [7.7.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.6.0...v7.7.0) (2026-03-03)


### Features

* ESLint 10 + stealth plugin + VisaCal login fix + pino logger ([#92](https://github.com/sergienko4/israeli-bank-scrapers/issues/92)) ([5c7afc6](https://github.com/sergienko4/israeli-bank-scrapers/commit/5c7afc633c4d9ee7cc4dd647f115c258bbcb4d74))

## [7.6.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.5.1...v7.6.0) (2026-03-02)


### Features

* **ci:** expand pre-commit to 8-gate validation matching CI pipeline ([#82](https://github.com/sergienko4/israeli-bank-scrapers/issues/82)) ([c715912](https://github.com/sergienko4/israeli-bank-scrapers/commit/c7159120f31fe731717013e26d637d064e7df13a))


### Bug Fixes

* **esm:** change OneZero moment import to bare specifier ([#81](https://github.com/sergienko4/israeli-bank-scrapers/issues/81)) ([a44b219](https://github.com/sergienko4/israeli-bank-scrapers/commit/a44b219c001862fb50467691ba62f81c67894cf7))

## [7.5.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.5.0...v7.5.1) (2026-03-02)


### Bug Fixes

* **ci:** replace Babel with tsup in release-please publish workflow ([#79](https://github.com/sergienko4/israeli-bank-scrapers/issues/79)) ([41b82d8](https://github.com/sergienko4/israeli-bank-scrapers/commit/41b82d8dee93d574fb3adc74ea3441e984016943))

## [7.5.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.4.0...v7.5.0) (2026-03-02)


### Features

* **toolchain:** zero-compromise ESLint + strict types + tsup ESM build ([#76](https://github.com/sergienko4/israeli-bank-scrapers/issues/76)) ([aaa6751](https://github.com/sergienko4/israeli-bank-scrapers/commit/aaa6751dae2dc8b4d1fc56895d01a84ee8b05783))

## [7.4.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.3.1...v7.4.0) (2026-03-01)


### Features

* **eslint+naming:** PascalCase file/folder convention, strict naming rules, generic login fix + Max domain fix ([#74](https://github.com/sergienko4/israeli-bank-scrapers/issues/74)) ([aecce66](https://github.com/sergienko4/israeli-bank-scrapers/commit/aecce667f5257212f0d37943b025f13a969bb5e3))

## [7.3.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.3.0...v7.3.1) (2026-02-28)


### Bug Fixes

* **discount:** return success with 0 txns when API has no records in range ([#72](https://github.com/sergienko4/israeli-bank-scrapers/issues/72)) ([20579fd](https://github.com/sergienko4/israeli-bank-scrapers/commit/20579fd9c564d7a003fd42adb9a9b92df45d8b1d))

## [7.3.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.2.0...v7.3.0) (2026-02-28)


### Features

* **e2e:** add Beinleumi OTP-screen CI test ([#67](https://github.com/sergienko4/israeli-bank-scrapers/issues/67)) ([ba67f00](https://github.com/sergienko4/israeli-bank-scrapers/commit/ba67f0075e2db9a7128f72a39096bedcdeb6604e))

## [7.2.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.1.0...v7.2.0) (2026-02-28)


### Features

* add TypeDoc auto-docs published to GitHub Pages ([#68](https://github.com/sergienko4/israeli-bank-scrapers/issues/68)) ([173ddfc](https://github.com/sergienko4/israeli-bank-scrapers/commit/173ddfcf6d24be8c8d65f1d6300d2bbf6c15cb43))

## [7.1.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.0.3...v7.1.0) (2026-02-28)


### Features

* resilient login field detection — 4-round selector fallback + bank registry ([#63](https://github.com/sergienko4/israeli-bank-scrapers/issues/63)) ([d67a59f](https://github.com/sergienko4/israeli-bank-scrapers/commit/d67a59f0b44af42c10f610778049ead24e9c6b07))


### Bug Fixes

* **e2e:** replace broken Beinleumi MATAF test with Massad ([#65](https://github.com/sergienko4/israeli-bank-scrapers/issues/65)) ([947f8f3](https://github.com/sergienko4/israeli-bank-scrapers/commit/947f8f3ba7af17814853196d84a50d5740955dc8))
* **visa-cal:** increase getCards session storage timeout 10s → 30s ([#66](https://github.com/sergienko4/israeli-bank-scrapers/issues/66)) ([a8fc4e5](https://github.com/sergienko4/israeli-bank-scrapers/commit/a8fc4e572c363dcf9ee99e2f70c894aca9d8efe1))

## [7.0.3](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.0.2...v7.0.3) (2026-02-27)


### Bug Fixes

* surface network errors in fetchPostWithinPage and fix Amex login diagnostics ([#61](https://github.com/sergienko4/israeli-bank-scrapers/issues/61)) ([4da69dd](https://github.com/sergienko4/israeli-bank-scrapers/commit/4da69dd4a5738a0cb4d76813c2dce709cabbb4a3))

## [7.0.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.0.1...v7.0.2) (2026-02-26)


### Bug Fixes

* throw error browser version mismatches Playwright's expected Chromium ([#59](https://github.com/sergienko4/israeli-bank-scrapers/issues/59)) ([a15b018](https://github.com/sergienko4/israeli-bank-scrapers/commit/a15b01843f7e4c31612069bf7b38432473d700e2))

## [7.0.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v7.0.0...v7.0.1) (2026-02-26)


### Bug Fixes

* add 403 retry with 15s delay for WAF-blocked datacenter IPs ([#57](https://github.com/sergienko4/israeli-bank-scrapers/issues/57)) ([98eadd7](https://github.com/sergienko4/israeli-bank-scrapers/commit/98eadd70d318a66574cb4a3328d10a4e1ee66ba7))

## [7.0.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.9.2...v7.0.0) (2026-02-26)


### ⚠ BREAKING CHANGES

* browser/browserContext/preparePage options now expect Playwright types. getPuppeteerConfig() removed.

### Features

* migrate from Puppeteer to Playwright ([#54](https://github.com/sergienko4/israeli-bank-scrapers/issues/54)) ([4974e0f](https://github.com/sergienko4/israeli-bank-scrapers/commit/4974e0f1e49fd4545ac01249df0f23ef2dafd93f))

## [6.9.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.9.1...v6.9.2) (2026-02-26)


### Bug Fixes

* CodeQL incomplete-sanitization in max.ts + enable Discount in CI ([#52](https://github.com/sergienko4/israeli-bank-scrapers/issues/52)) ([dccf481](https://github.com/sergienko4/israeli-bank-scrapers/commit/dccf481df80b1569d4175fe6bcbf0abcd4d37b6c))

## [6.9.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.9.0...v6.9.1) (2026-02-26)


### Bug Fixes

* bypass Cloudflare WAF for Amex/Isracard with retry + manual stealth ([dd3a6a1](https://github.com/sergienko4/israeli-bank-scrapers/commit/dd3a6a18f50757517000f2341d4ea892e23bb752))
* bypass Cloudflare WAF for Amex/Isracard with retry + manual stealth ([#49](https://github.com/sergienko4/israeli-bank-scrapers/issues/49)) ([dd3a6a1](https://github.com/sergienko4/israeli-bank-scrapers/commit/dd3a6a18f50757517000f2341d4ea892e23bb752))

## [6.9.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.8.2...v6.9.0) (2026-02-25)


### Features

* integrate puppeteer-extra-plugin-stealth for enhanced anti-detection ([#47](https://github.com/sergienko4/israeli-bank-scrapers/issues/47)) ([fadb0dc](https://github.com/sergienko4/israeli-bank-scrapers/commit/fadb0dc7362aaf3a9c85955a82d0c813e2ec9425))

## [6.8.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.8.1...v6.8.2) (2026-02-25)


### Bug Fixes

* resolve Jest 30 test-exclude crash on Node 22 ([#45](https://github.com/sergienko4/israeli-bank-scrapers/issues/45)) ([e146bf2](https://github.com/sergienko4/israeli-bank-scrapers/commit/e146bf2529f015c9010050127b829d35dd4b217c))

## [6.8.1](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.8.0...v6.8.1) (2026-02-25)


### Bug Fixes

* replace node-fetch with native fetch() API ([#41](https://github.com/sergienko4/israeli-bank-scrapers/issues/41)) ([9e12cef](https://github.com/sergienko4/israeli-bank-scrapers/commit/9e12cefd260c5890d0ea35c0f995160badf07fd6))

## [6.8.0](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.8...v6.8.0) (2026-02-24)


### Features

* apply anti-detection to ALL scrapers via base class ([#32](https://github.com/sergienko4/israeli-bank-scrapers/issues/32)) ([d8e9e5e](https://github.com/sergienko4/israeli-bank-scrapers/commit/d8e9e5e2f04e9cb22c9980e76fbaeab88df2317e))

## [6.7.8](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.7...v6.7.8) (2026-02-24)


### Bug Fixes

* ratchet coverage thresholds to prevent regression ([#29](https://github.com/sergienko4/israeli-bank-scrapers/issues/29)) ([ed824c8](https://github.com/sergienko4/israeli-bank-scrapers/commit/ed824c837e3d780921e242dd7ab2c35f9132e840))

## [6.7.7](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.6...v6.7.7) (2026-02-24)


### Bug Fixes

* **ci:** use PAT for release-please to trigger CI on PRs ([#22](https://github.com/sergienko4/israeli-bank-scrapers/issues/22)) ([664c323](https://github.com/sergienko4/israeli-bank-scrapers/commit/664c32367531607c4bf17367fe57b471de2d4157))


### Documentation

* update documentation to match current CI/CD setup ([#23](https://github.com/sergienko4/israeli-bank-scrapers/issues/23)) ([e248f5f](https://github.com/sergienko4/israeli-bank-scrapers/commit/e248f5f0c0cf903a623780469ace58aa21b7659c))

## [6.7.6](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.5...v6.7.6) (2026-02-24)


### Code Refactoring

* **ci:** improve workflow quality from review ([#19](https://github.com/sergienko4/israeli-bank-scrapers/issues/19)) ([8084b1c](https://github.com/sergienko4/israeli-bank-scrapers/commit/8084b1c054e213b2b6fa3e28b6a60123f97a178f))

## [6.7.5](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.4...v6.7.5) (2026-02-24)


### Bug Fixes

* **ci:** install npm 11+ for Trusted Publishing OIDC support ([0a22fc1](https://github.com/sergienko4/israeli-bank-scrapers/commit/0a22fc1f7509a08055a0bb36f5280a2ac5a2a653))
* update Node to 22.14.0 for npm Trusted Publishing support ([37625ba](https://github.com/sergienko4/israeli-bank-scrapers/commit/37625ba2ea040259d61a7d85fb4abc7b8c1534b6))

## [6.7.4](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.3...v6.7.4) (2026-02-24)


### Bug Fixes

* **ci:** add NPM_TOKEN for CI publishing ([dc3552f](https://github.com/sergienko4/israeli-bank-scrapers/commit/dc3552f36193ab01962e052b542f4547e470721a))
* **ci:** trigger publish on GitHub Release (not tag push) ([ab00b4b](https://github.com/sergienko4/israeli-bank-scrapers/commit/ab00b4b9d6acd8982f9ed7ede36c2bdde78e6aae))

## [6.7.3](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.2...v6.7.3) (2026-02-24)


### Code Refactoring

* improve code quality from review ([1687e57](https://github.com/sergienko4/israeli-bank-scrapers/commit/1687e57f71156d85f836957e6ebf3984892d7e30))

## [6.7.2](https://github.com/sergienko4/israeli-bank-scrapers/compare/v6.7.1...v6.7.2) (2026-02-24)


### Bug Fixes

* bypass Amex/Isracard WAF with anti-detection headers ([1cc4875](https://github.com/sergienko4/israeli-bank-scrapers/commit/1cc4875f5a54b224d11ddf6bc8c61da619380606))
