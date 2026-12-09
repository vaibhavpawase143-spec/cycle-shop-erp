import en from './locales/en.json';
import mr from './locales/mr.json';

const extra = {
  en: {
    dataSource: 'Data Source', noneDetailed: 'None (Detailed Rows)', count: 'COUNT', sum: 'SUM', avg: 'AVG',
    templateNameRequired: 'Enter a Template Name before saving', failedCatalog: 'Failed to load reports catalog',
    failedReport: 'Failed to run report', failedCustom: 'Failed to run custom report', failedTemplate: 'Failed to save report template',
    failedDelete: 'Failed to delete template', failedExport: 'Unable to export report', noResult: 'No report result',
    downloadJson: 'Download JSON', downloadCsv: 'Download CSV', ownerPermission: 'Owner / Cost Permission',
  },
  mr: {
    dataSource: 'माहिती स्रोत', noneDetailed: 'नाही (तपशीलवार ओळी)', count: 'मोजणी', sum: 'बेरीज', avg: 'सरासरी',
    templateNameRequired: 'जतन करण्यापूर्वी नमुन्याचे नाव लिहा', failedCatalog: 'अहवाल सूची लोड करता आली नाही',
    failedReport: 'अहवाल चालवता आला नाही', failedCustom: 'सानुकूल अहवाल चालवता आला नाही', failedTemplate: 'अहवाल नमुना जतन करता आला नाही',
    failedDelete: 'नमुना हटवता आला नाही', failedExport: 'अहवाल निर्यात करता आला नाही', noResult: 'अहवालाचा निकाल नाही',
    downloadJson: 'JSON डाउनलोड करा', downloadCsv: 'CSV डाउनलोड करा', ownerPermission: 'मालक / खर्च परवानगी',
  },
};
export const REPORTS_STRINGS = { en: { ...en.reports, ...extra.en }, mr: { ...mr.reports, ...extra.mr } };
