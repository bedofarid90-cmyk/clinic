# Egyptian medicine catalog source

`egyptian-drugs.json` is the 25,070-row snapshot from [karem505/egyptian-drug-database](https://github.com/karem505/egyptian-drug-database), last updated by that project in June 2026. The repository states that the dataset is released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The project describes its source as medicines registered in Egypt and provides English trade name, Arabic phonetic search alias, scientific composition, manufacturer, drug class, route, and retail price. The Arabic field is a search alias, not necessarily the EDA-registered Arabic brand name. The import therefore stores it only in `search_alias_ar`; the prescription keeps the English trade name unless a clinic has entered a confirmed Arabic name.

The runtime import deliberately does not copy retail prices, indications, or dosing instructions. The dataset itself says its contents are informational and should be checked against the EDA and a licensed pharmacist before clinical use. The Egyptian Drug Authority's [Egyptian Drug Database](https://www.edaegypt.gov.eg/) is the source of truth for current registration, composition, and product details. Its [EDDB search procedure](https://edaegypt.gov.eg/media/ajqiccqc/np-ppma-18-mechanism-of-egyptian-drug-database-eddb-searching-tool.pdf) describes searching by trade name, registration number, applicant, or generic name and checking product details.

This bundled file is a dated snapshot. Refresh it from the source only after reviewing the upstream data and then change the import key in `server/src/database/schema.js`; an import key prevents the same snapshot from being inserted twice.
