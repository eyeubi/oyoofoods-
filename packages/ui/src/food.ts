// The apps type-check this file without the ui package's own include list; the reference brings
// the *.jpg / *.png declarations along (a .d.ts cannot be imported at runtime).
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./assets.d.ts" />
import type { ImageSourcePropType } from 'react-native';
import catBurgers from '../assets/food/cat-burgers.jpg';
import catPizza from '../assets/food/cat-pizza.jpg';
import catDesi from '../assets/food/cat-desi.jpg';
import catChinese from '../assets/food/cat-chinese.jpg';
import catDesserts from '../assets/food/cat-desserts.jpg';
import catDrinks from '../assets/food/cat-drinks.jpg';
import catBbqRolls from '../assets/food/cat-bbq-rolls.jpg';
import catSeafood from '../assets/food/cat-seafood.jpg';
import catPasta from '../assets/food/cat-pasta.jpg';
import catBreakfast from '../assets/food/cat-breakfast.jpg';
import catFastFood from '../assets/food/cat-fast-food.jpg';
import catCoffeeTea from '../assets/food/cat-coffee-tea.jpg';
import catHealthy from '../assets/food/cat-healthy.jpg';
import catJapanese from '../assets/food/cat-japanese.jpg';
import catIceCream from '../assets/food/cat-ice-cream.jpg';
import catChicken from '../assets/food/cat-chicken.jpg';
import svcFood from '../assets/food/svc-food.jpg';
import svcOffers from '../assets/food/svc-offers.jpg';
import svcNew from '../assets/food/svc-new.jpg';
import martMilk from '../assets/food/mart-milk.png';
import martBread from '../assets/food/mart-bread.png';
import martEggs from '../assets/food/mart-eggs.png';
import martTomatoes from '../assets/food/mart-tomatoes.png';
import groCarrots from '../assets/food/grocery-carrots.png';
import groBanana from '../assets/food/grocery-banana.png';
import groApple from '../assets/food/grocery-apple.png';
import groPotatoes from '../assets/food/grocery-potatoes.png';
import bg1 from '../assets/food/bg-1.jpg';
import bg2 from '../assets/food/bg-2.jpg';
import bg3 from '../assets/food/bg-3.jpg';
import bg4 from '../assets/food/bg-4.jpg';
import bg5 from '../assets/food/bg-5.jpg';
import bg6 from '../assets/food/bg-6.jpg';

/**
 * Food photos bundled with the apps (see assets/food/SOURCES.txt). They are demo photos from
 * TheMealDB / TheCocktailDB: replace them with licensed or own photography before launch.
 */
export const FOOD_PHOTOS = {
  /** Round category tiles on the customer home, by store category slug. */
  categories: {
    burgers: catBurgers,
    pizza: catPizza,
    desi: catDesi,
    chinese: catChinese,
    desserts: catDesserts,
    drinks: catDrinks,
    'bbq-rolls': catBbqRolls,
    seafood: catSeafood,
    pasta: catPasta,
    breakfast: catBreakfast,
    'fast-food': catFastFood,
    'coffee-tea': catCoffeeTea,
    healthy: catHealthy,
    japanese: catJapanese,
    'ice-cream': catIceCream,
    chicken: catChicken,
  } as Record<string, ImageSourcePropType>,
  services: {
    food: svcFood as ImageSourcePropType,
    offers: svcOffers as ImageSourcePropType,
    fresh: svcNew as ImageSourcePropType,
  },
  /** Grocery items on transparent backgrounds, for the Mart tile and banner. */
  mart: [martMilk, martBread, martEggs, martTomatoes] as ImageSourcePropType[],
  /** Fruit and veg on transparent backgrounds, for the Grocery tile. */
  grocery: [groCarrots, groBanana, groApple, groPotatoes] as ImageSourcePropType[],
  /** Large plates for the splash and sign-in backgrounds. */
  plates: [bg1, bg2, bg3, bg4, bg5, bg6] as ImageSourcePropType[],
};
