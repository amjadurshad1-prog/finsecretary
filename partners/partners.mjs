// Three fictional suppliers with different pricing habits, so no one of them always wins.
// The build writes each one out as its own agentic website. A real supplier can start from
// the same template: partners/template.mjs holds the whole contract.
//
// opening and floor are shares of what the visitor pays now. A partner that is asked to
// beat a rival goes one dollar under it, but never below its floor.
export const PARTNERS = [
  {
    id: "northlight", network: "northlight_quotes", front: "northlight_desk", brand: "Northlight Switch", port: 8081, color: "#5b3fb8",
    tagline: "Low prices for people who can commit.",
    plan: "Two-Year Saver", contract_months: 24, price_lock_months: 12, setup_fee: 25, exit_fee: 150,
    terms: "The price may rise after month 12. Leaving early costs $150.",
    rates: { electricity: [0.86, 0.80], gas: [0.87, 0.82], internet: [0.74, 0.66], mobile: [0.72, 0.65], tv: [0.80, 0.74], home_insurance: [0.90, 0.85], auto_insurance: [0.88, 0.83], life_insurance: [0.92, 0.89] },
  },
  {
    id: "commons", network: "commons_quotes", front: "commons_desk", brand: "Commons Co-op", port: 8082, color: "#17694a",
    tagline: "Member-owned. Leave whenever you like.",
    plan: "Member Monthly", contract_months: 0, price_lock_months: 6, setup_fee: 0, exit_fee: 0,
    terms: "No contract. Members get 30 days' notice of any price change.",
    rates: { electricity: [0.91, 0.87], gas: [0.92, 0.88], internet: [0.81, 0.76], mobile: [0.78, 0.71], tv: [0.88, 0.84], home_insurance: [0.94, 0.90], auto_insurance: [0.93, 0.88] },
  },
  {
    id: "harbourquill", network: "harbourquill_quotes", front: "harbourquill_desk", brand: "Harbour & Quill", port: 8083, color: "#9a3d14",
    tagline: "One price, fixed for the whole contract.",
    plan: "Fixed 12", contract_months: 12, price_lock_months: 12, setup_fee: 10, exit_fee: 60,
    terms: "The price cannot change during the 12 months.",
    rates: { electricity: [0.89, 0.84], gas: [0.90, 0.85], internet: [0.79, 0.71], mobile: [0.80, 0.74], home_insurance: [0.84, 0.78], auto_insurance: [0.85, 0.79], life_insurance: [0.90, 0.86] },
  },
];

// Two fictional grocers. A grocer prices items from the shared list in site/js/grocery.js:
// its usual price is the list's typical price times `factor`, and `deals` override it this week.
export const GROCERS = [
  {
    id: "maplebasket", network: "maplebasket_prices", front: "maplebasket_desk", brand: "Maple Basket Market", port: 8084, color: "#b5501c",
    tagline: "Weekly deals on the basics.", factor: 0.97,
    deals: { butter_454g: 4.99, eggs_12: 3.99, chicken_breast_1kg: 11.99, coffee_925g: 10.99, apples_3lb: 3.99, laundry_detergent_2l: 8.99 },
  },
  {
    id: "cornerstone", network: "cornerstone_prices", front: "cornerstone_desk", brand: "Cornerstone Pantry", port: 8085, color: "#2d6a8f",
    tagline: "Low everyday prices. No coupons.", factor: 0.9,
    deals: { milk_4l: 5.49, bananas_1lb: 0.59, rice_2kg: 4.49, toilet_paper_12: 7.99, ground_beef_1lb: 5.49 },
  },
];
