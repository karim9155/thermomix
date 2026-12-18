// The seller as printed at the foot of every invoice and quote, word for
// word from InoCasa's own invoice template.

export const COMPANY_FOOTER = {
  name: 'Sté InoCasa SUARL de Capital 100 000 Dt',
  tagline: 'Distributeur officiel Thermomix® en Tunisie',
  address: 'RDC de l’immeuble VILLA JADE, C3 avenue du Stade, La Marsa, 2070 Tunis',
  mf: 'MF : 1922072 D/B/M/000',
  rne: 'R.N.E.: 1922072D',
  phone: 'Tél. : 22 08 14 14',
  email: 'E-mail : contact@inocasa.tn',
}

/** Sale source printed for a sale made by the shop itself, not an advisor. */
export const SHOP_SALE_SOURCE = { name: 'InoCasa', code: 'INOCASA' }

/**
 * Conditions générales de vente, printed on the back of every invoice
 * page — word for word from "CGV Inocasa 2025.docx". A line starting
 * with "–" is a list item.
 */
export const CGV_TITLE = 'Conditions générales de vente'
export const CGV_SECTIONS: { title: string; body: string }[] = [
  {
    title: "1. Préambule",
    body: "Les présentes Conditions Générales de Vente (CGV) régissent les ventes de produits effectuées par téléphone ou directement dans le local du vendeur, conformément au droit tunisien. Aucune vente n’est réalisée par internet."
  },
  {
    title: "2. Identification du vendeur",
    body: "Les présentes conditions générales de vente s’appliquent lorsque vous achetez des produits auprès d’InoCasa SUARL, une société dûment constituée et existant conformément aux lois Tunisiennes sous l’Identifiant Unique 1922072D et dont le siège social est situé à RDC de l’immeuble VILLA JADE, C3 avenue du Stade, La Marsa, 2070 Tunis."
  },
  {
    title: "3. Objet",
    body: "Les présentes Conditions Générales de Vente (CGV) fixent les droits et obligations des parties dans le cadre de la vente de produits en Tunisie uniquement réalisés par le vendeur à son client. Toute commande implique l’adhésion sans réserve aux présentes CGV.\nLes présentes conditions générales de vente (CGV), s’appliquent à toute commande passée par client à la société InoCasa. Les présentes CGV sont susceptibles d’être modifiées à tout moment par Inocasa suarl.\nIl vous appartient de les consulter et de les accepter formellement avant toute commande. Les CGV applicables sont celles figurant sur le site au moment de la commande Toute commande passée par le client suppose l’acceptation entière, sans réserve et sans condition des CGV en vigueur au moment de ladite commande."
  },
  {
    title: "4. Commande",
    body: "Les commandes sont à effectuées par téléphone ou directement dans le local du vendeur au lieu du siège social de la Société Inocasa Suarl à Tunis. La société n’accepte pas la passation de commande par internet."
  },
  {
    title: "5. Prix",
    body: "Les prix affichés pour nos produits sont en dinars tunisiens et incluent la TVA, sauf indication contraire.\nNos prix affichés ne comprennent pas les frais de livraison, qui seront ajoutés au prix total de votre commande.\nInocasa SUARL se réserve le droit de modifier ses prix à tout moment. Les produits seront facturés au tarif en vigueur au moment de la commande."
  },
  {
    title: "6. Descriptions des produits",
    body: "Les produits vendus sont décrits avec leurs caractéristiques essentielles. Le vendeur s’engage à ce que les produits correspondent aux descriptions communiquées au client avant la vente."
  },
  {
    title: "7. Modes de paiement et traitement",
    body: "Le paiement est exigible immédiatement, sauf accord contraire. Les modes de paiement acceptés sont : espèces, chèque bancaire, virement."
  },
  {
    title: "8. Livraison",
    body: "Les produits peuvent être retirés sur place au lieu du siège social ou livrés à l’adresse convenue.\nLes frais d’expédition seront supportés par le client. Les délais de livraison sont estimés entre 1 et 20 jours ouvrables après expédition, en fonction de votre localisation. Toutefois, en raison de circonstances indépendantes de notre volonté, des retards peuvent survenir. En cas de retard imprévu, nous vous contacterons.\nLes commandes seront expédiées par un service de transporteur de notre choix.\nTous les risques de perte ou d’endommagement des produits vous sont transférés dès leur expédition."
  },
  {
    title: "9. Réserve de propriété",
    body: "Le vendeur conserve la propriété des biens jusqu’au paiement intégral du prix. Avant le complet paiement, le client détient les produits à titre de dépositaire."
  },
  {
    title: "10. Propriété Intellectuelle",
    body: "Tous les textes, commentaires, ouvrages, illustrations et images reproduits sur le site sont réservés au titre du droit d’auteur ainsi qu’au titre de la propriété intellectuelle et pour le monde entier. A ce titre et conformément aux dispositions du Code de la Propriété Intellectuelle, seule est autorisée l’utilisation pour un usage privé sous réserve de dispositions différentes voire plus restrictives du Code de la Propriété Intellectuelle. Toute autre utilisation est constitutive de contrefaçon et sanctionnée au titre de la Propriété Intellectuelle. Toute reproduction totale ou partielle du catalogue de Inocasa Suarl est strictement interdite."
  },
  {
    title: "11. Garantie",
    body: "Les produits achetés chez Inocasa suarl donnent droit à la garantie dont la durée est indiquée sur la fiche article des produits. En tout état de cause, vous bénéficiez des garanties légales de conformité et des vices cachés, et ce conformément aux dispositions légales en vigueur en Tunisie et, pour une durée minimale d’une année.\nPour pouvoir bénéficier de la garantie des produits il convient impérativement de nous adresser la facture d’achat avec votre produit.\nLes garanties contractuelles ne couvrent pas :\n– Le remplacement des consommables,\n– L’utilisation anormale ou non conforme des produits. Nous vous invitons à cet égard à consulter attentivement la notice d’emploi fournie avec les produits\n– Les pannes liées aux accessoires (câbles d’alimentation)\n– Les défauts et leurs conséquences dus à l’intervention d’un réparateur autre que Inocasa suarl\n– Les défauts et leurs conséquences liés à l’utilisation non conforme à l’usage pour lequel le produit est destiné (utilisation professionnelle, collective…)\n– Les défauts et leurs conséquences liés à toute cause extérieure\nTout matériel cassé, brûlé ou endommagé n’est pas couvert par la garantie constructrice."
  },
  {
    title: "12. Loi applicable et tribunaux compétents",
    body: "Toutes les conditions sont régies et interprétées conformément aux lois de la République tunisienne.\nTout litige pouvant découler des présentes conditions relève de la compétence exclusive des tribunaux compétents du Tunis 1"
  }
]
