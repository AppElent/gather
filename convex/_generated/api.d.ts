/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accountPortal from "../accountPortal.js";
import type * as accounts from "../accounts.js";
import type * as activity from "../activity.js";
import type * as aiUsage from "../aiUsage.js";
import type * as babies from "../babies.js";
import type * as babyEvents from "../babyEvents.js";
import type * as calendar from "../calendar.js";
import type * as calendarSubscriptions from "../calendarSubscriptions.js";
import type * as cascade from "../cascade.js";
import type * as crons from "../crons.js";
import type * as dataExport from "../dataExport.js";
import type * as emergencyKit from "../emergencyKit.js";
import type * as energy from "../energy.js";
import type * as energyAssets from "../energyAssets.js";
import type * as energyCheapestPush from "../energyCheapestPush.js";
import type * as energyContracts from "../energyContracts.js";
import type * as energyEnelogic from "../energyEnelogic.js";
import type * as energyHomeAssistant from "../energyHomeAssistant.js";
import type * as energyHomeWizard from "../energyHomeWizard.js";
import type * as energyPriceFetch from "../energyPriceFetch.js";
import type * as energyPrices from "../energyPrices.js";
import type * as energyReadings from "../energyReadings.js";
import type * as energySolar from "../energySolar.js";
import type * as energySources from "../energySources.js";
import type * as energySuppliers from "../energySuppliers.js";
import type * as energyUsage from "../energyUsage.js";
import type * as groceryCategories from "../groceryCategories.js";
import type * as groceryChanges from "../groceryChanges.js";
import type * as groceryLines from "../groceryLines.js";
import type * as groceryPrune from "../groceryPrune.js";
import type * as groceryRetailerProducts from "../groceryRetailerProducts.js";
import type * as groceryStaples from "../groceryStaples.js";
import type * as groups from "../groups.js";
import type * as holdings from "../holdings.js";
import type * as home from "../home.js";
import type * as houses from "../houses.js";
import type * as http from "../http.js";
import type * as integrations from "../integrations.js";
import type * as jobFailures from "../jobFailures.js";
import type * as kitJobs from "../kitJobs.js";
import type * as kitchen from "../kitchen.js";
import type * as lib_aiUsage from "../lib/aiUsage.js";
import type * as lib_anthropic from "../lib/anthropic.js";
import type * as lib_appleSignIn from "../lib/appleSignIn.js";
import type * as lib_babyEvents from "../lib/babyEvents.js";
import type * as lib_calendar from "../lib/calendar.js";
import type * as lib_calendarFeeds from "../lib/calendarFeeds.js";
import type * as lib_clerkUsers from "../lib/clerkUsers.js";
import type * as lib_connectedApps from "../lib/connectedApps.js";
import type * as lib_dailyPushContent from "../lib/dailyPushContent.js";
import type * as lib_dailyPushes from "../lib/dailyPushes.js";
import type * as lib_dataExport from "../lib/dataExport.js";
import type * as lib_dayReads from "../lib/dayReads.js";
import type * as lib_displayName from "../lib/displayName.js";
import type * as lib_energy from "../lib/energy.js";
import type * as lib_energyAssetLinks from "../lib/energyAssetLinks.js";
import type * as lib_energyChannelLimit from "../lib/energyChannelLimit.js";
import type * as lib_energyDay from "../lib/energyDay.js";
import type * as lib_energyManual from "../lib/energyManual.js";
import type * as lib_energyOffPeriods from "../lib/energyOffPeriods.js";
import type * as lib_energyPriceDay from "../lib/energyPriceDay.js";
import type * as lib_energyPriceRows from "../lib/energyPriceRows.js";
import type * as lib_energyUsage from "../lib/energyUsage.js";
import type * as lib_energyWritePace from "../lib/energyWritePace.js";
import type * as lib_eventReminders from "../lib/eventReminders.js";
import type * as lib_finance from "../lib/finance.js";
import type * as lib_groceryAi from "../lib/groceryAi.js";
import type * as lib_groceryCategories from "../lib/groceryCategories.js";
import type * as lib_groceryFields from "../lib/groceryFields.js";
import type * as lib_groceryLinesAi from "../lib/groceryLinesAi.js";
import type * as lib_groceryStaples from "../lib/groceryStaples.js";
import type * as lib_groupAccess from "../lib/groupAccess.js";
import type * as lib_groupCascade from "../lib/groupCascade.js";
import type * as lib_groupSlugs from "../lib/groupSlugs.js";
import type * as lib_homeAssistant from "../lib/homeAssistant.js";
import type * as lib_homeAssistantAddress from "../lib/homeAssistantAddress.js";
import type * as lib_homeAssistantUrl from "../lib/homeAssistantUrl.js";
import type * as lib_idempotency from "../lib/idempotency.js";
import type * as lib_kitDelivery from "../lib/kitDelivery.js";
import type * as lib_kitFields from "../lib/kitFields.js";
import type * as lib_kitReminders from "../lib/kitReminders.js";
import type * as lib_kitchen from "../lib/kitchen.js";
import type * as lib_loyaltyCards from "../lib/loyaltyCards.js";
import type * as lib_mealGroceries from "../lib/mealGroceries.js";
import type * as lib_mealIdeasAi from "../lib/mealIdeasAi.js";
import type * as lib_mealPlan from "../lib/mealPlan.js";
import type * as lib_mealPreferences from "../lib/mealPreferences.js";
import type * as lib_noteImages from "../lib/noteImages.js";
import type * as lib_noteImagesHttp from "../lib/noteImagesHttp.js";
import type * as lib_noteSearch from "../lib/noteSearch.js";
import type * as lib_notificationFields from "../lib/notificationFields.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_nutrition from "../lib/nutrition.js";
import type * as lib_nutritionAiEstimate from "../lib/nutritionAiEstimate.js";
import type * as lib_order from "../lib/order.js";
import type * as lib_photoAddresses from "../lib/photoAddresses.js";
import type * as lib_potReceiptsHttp from "../lib/potReceiptsHttp.js";
import type * as lib_pots from "../lib/pots.js";
import type * as lib_preparePhotoBytes from "../lib/preparePhotoBytes.js";
import type * as lib_purgePage from "../lib/purgePage.js";
import type * as lib_receiptAi from "../lib/receiptAi.js";
import type * as lib_recipeAiExtract from "../lib/recipeAiExtract.js";
import type * as lib_recipeFields from "../lib/recipeFields.js";
import type * as lib_recipeParsing from "../lib/recipeParsing.js";
import type * as lib_recipePhotoLimits from "../lib/recipePhotoLimits.js";
import type * as lib_recipePhotosHttp from "../lib/recipePhotosHttp.js";
import type * as lib_recipeShares from "../lib/recipeShares.js";
import type * as lib_safeFetch from "../lib/safeFetch.js";
import type * as lib_savedSplitPot from "../lib/savedSplitPot.js";
import type * as lib_searchText from "../lib/searchText.js";
import type * as lib_seed_apply from "../lib/seed/apply.js";
import type * as lib_seed_localEnergyHours from "../lib/seed/localEnergyHours.js";
import type * as lib_seed_retailerCatalog from "../lib/seed/retailerCatalog.js";
import type * as lib_seed_sampleHousehold from "../lib/seed/sampleHousehold.js";
import type * as lib_seed_sampleRun from "../lib/seed/sampleRun.js";
import type * as lib_seed_tastingCatalog from "../lib/seed/tastingCatalog.js";
import type * as lib_sessions from "../lib/sessions.js";
import type * as lib_sharing from "../lib/sharing.js";
import type * as lib_slugs from "../lib/slugs.js";
import type * as lib_stableDigest from "../lib/stableDigest.js";
import type * as lib_storedFiles from "../lib/storedFiles.js";
import type * as lib_subtasks from "../lib/subtasks.js";
import type * as lib_svix from "../lib/svix.js";
import type * as lib_taskAssignee from "../lib/taskAssignee.js";
import type * as lib_taskDueTime from "../lib/taskDueTime.js";
import type * as lib_taskFields from "../lib/taskFields.js";
import type * as lib_taskLists from "../lib/taskLists.js";
import type * as lib_taskPeople from "../lib/taskPeople.js";
import type * as lib_taskProviders_index from "../lib/taskProviders/index.js";
import type * as lib_taskProviders_notion from "../lib/taskProviders/notion.js";
import type * as lib_taskProviders_revoke from "../lib/taskProviders/revoke.js";
import type * as lib_taskProviders_todoist from "../lib/taskProviders/todoist.js";
import type * as lib_taskProviders_types from "../lib/taskProviders/types.js";
import type * as lib_taskReminders from "../lib/taskReminders.js";
import type * as lib_taskRepeat from "../lib/taskRepeat.js";
import type * as lib_taskSections from "../lib/taskSections.js";
import type * as lib_tastings from "../lib/tastings.js";
import type * as lib_tvAuth from "../lib/tvAuth.js";
import type * as lib_tvHttp from "../lib/tvHttp.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_watchAccess from "../lib/watchAccess.js";
import type * as lib_watchBarcodes from "../lib/watchBarcodes.js";
import type * as lib_watchDevices from "../lib/watchDevices.js";
import type * as lib_watchHttp from "../lib/watchHttp.js";
import type * as lib_watchKeys from "../lib/watchKeys.js";
import type * as lib_watchRateLimits from "../lib/watchRateLimits.js";
import type * as lib_weekPlanAi from "../lib/weekPlanAi.js";
import type * as loyaltyCards from "../loyaltyCards.js";
import type * as maintenance from "../maintenance.js";
import type * as mealGroceries from "../mealGroceries.js";
import type * as mealIdeas from "../mealIdeas.js";
import type * as mealPlan from "../mealPlan.js";
import type * as mealPlanDrafts from "../mealPlanDrafts.js";
import type * as mealPreferences from "../mealPreferences.js";
import type * as migrations from "../migrations.js";
import type * as mortgages from "../mortgages.js";
import type * as netWorth from "../netWorth.js";
import type * as noteImages from "../noteImages.js";
import type * as notes from "../notes.js";
import type * as notifications from "../notifications.js";
import type * as photoAddressKeys from "../photoAddressKeys.js";
import type * as pots from "../pots.js";
import type * as recipeImport from "../recipeImport.js";
import type * as recipeNutrition from "../recipeNutrition.js";
import type * as recipePhotos from "../recipePhotos.js";
import type * as recipes from "../recipes.js";
import type * as recurringCosts from "../recurringCosts.js";
import type * as savingsGoals from "../savingsGoals.js";
import type * as search from "../search.js";
import type * as seed from "../seed.js";
import type * as splitScenarios from "../splitScenarios.js";
import type * as taskLists from "../taskLists.js";
import type * as taskSections from "../taskSections.js";
import type * as tasks from "../tasks.js";
import type * as tastings from "../tastings.js";
import type * as tv from "../tv.js";
import type * as tvAuth from "../tvAuth.js";
import type * as tvGrants from "../tvGrants.js";
import type * as users from "../users.js";
import type * as watch from "../watch.js";
import type * as watchChanges from "../watchChanges.js";
import type * as watchReads from "../watchReads.js";
import type * as widgets from "../widgets.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accountPortal: typeof accountPortal;
  accounts: typeof accounts;
  activity: typeof activity;
  aiUsage: typeof aiUsage;
  babies: typeof babies;
  babyEvents: typeof babyEvents;
  calendar: typeof calendar;
  calendarSubscriptions: typeof calendarSubscriptions;
  cascade: typeof cascade;
  crons: typeof crons;
  dataExport: typeof dataExport;
  emergencyKit: typeof emergencyKit;
  energy: typeof energy;
  energyAssets: typeof energyAssets;
  energyCheapestPush: typeof energyCheapestPush;
  energyContracts: typeof energyContracts;
  energyEnelogic: typeof energyEnelogic;
  energyHomeAssistant: typeof energyHomeAssistant;
  energyHomeWizard: typeof energyHomeWizard;
  energyPriceFetch: typeof energyPriceFetch;
  energyPrices: typeof energyPrices;
  energyReadings: typeof energyReadings;
  energySolar: typeof energySolar;
  energySources: typeof energySources;
  energySuppliers: typeof energySuppliers;
  energyUsage: typeof energyUsage;
  groceryCategories: typeof groceryCategories;
  groceryChanges: typeof groceryChanges;
  groceryLines: typeof groceryLines;
  groceryPrune: typeof groceryPrune;
  groceryRetailerProducts: typeof groceryRetailerProducts;
  groceryStaples: typeof groceryStaples;
  groups: typeof groups;
  holdings: typeof holdings;
  home: typeof home;
  houses: typeof houses;
  http: typeof http;
  integrations: typeof integrations;
  jobFailures: typeof jobFailures;
  kitJobs: typeof kitJobs;
  kitchen: typeof kitchen;
  "lib/aiUsage": typeof lib_aiUsage;
  "lib/anthropic": typeof lib_anthropic;
  "lib/appleSignIn": typeof lib_appleSignIn;
  "lib/babyEvents": typeof lib_babyEvents;
  "lib/calendar": typeof lib_calendar;
  "lib/calendarFeeds": typeof lib_calendarFeeds;
  "lib/clerkUsers": typeof lib_clerkUsers;
  "lib/connectedApps": typeof lib_connectedApps;
  "lib/dailyPushContent": typeof lib_dailyPushContent;
  "lib/dailyPushes": typeof lib_dailyPushes;
  "lib/dataExport": typeof lib_dataExport;
  "lib/dayReads": typeof lib_dayReads;
  "lib/displayName": typeof lib_displayName;
  "lib/energy": typeof lib_energy;
  "lib/energyAssetLinks": typeof lib_energyAssetLinks;
  "lib/energyChannelLimit": typeof lib_energyChannelLimit;
  "lib/energyDay": typeof lib_energyDay;
  "lib/energyManual": typeof lib_energyManual;
  "lib/energyOffPeriods": typeof lib_energyOffPeriods;
  "lib/energyPriceDay": typeof lib_energyPriceDay;
  "lib/energyPriceRows": typeof lib_energyPriceRows;
  "lib/energyUsage": typeof lib_energyUsage;
  "lib/energyWritePace": typeof lib_energyWritePace;
  "lib/eventReminders": typeof lib_eventReminders;
  "lib/finance": typeof lib_finance;
  "lib/groceryAi": typeof lib_groceryAi;
  "lib/groceryCategories": typeof lib_groceryCategories;
  "lib/groceryFields": typeof lib_groceryFields;
  "lib/groceryLinesAi": typeof lib_groceryLinesAi;
  "lib/groceryStaples": typeof lib_groceryStaples;
  "lib/groupAccess": typeof lib_groupAccess;
  "lib/groupCascade": typeof lib_groupCascade;
  "lib/groupSlugs": typeof lib_groupSlugs;
  "lib/homeAssistant": typeof lib_homeAssistant;
  "lib/homeAssistantAddress": typeof lib_homeAssistantAddress;
  "lib/homeAssistantUrl": typeof lib_homeAssistantUrl;
  "lib/idempotency": typeof lib_idempotency;
  "lib/kitDelivery": typeof lib_kitDelivery;
  "lib/kitFields": typeof lib_kitFields;
  "lib/kitReminders": typeof lib_kitReminders;
  "lib/kitchen": typeof lib_kitchen;
  "lib/loyaltyCards": typeof lib_loyaltyCards;
  "lib/mealGroceries": typeof lib_mealGroceries;
  "lib/mealIdeasAi": typeof lib_mealIdeasAi;
  "lib/mealPlan": typeof lib_mealPlan;
  "lib/mealPreferences": typeof lib_mealPreferences;
  "lib/noteImages": typeof lib_noteImages;
  "lib/noteImagesHttp": typeof lib_noteImagesHttp;
  "lib/noteSearch": typeof lib_noteSearch;
  "lib/notificationFields": typeof lib_notificationFields;
  "lib/notifications": typeof lib_notifications;
  "lib/nutrition": typeof lib_nutrition;
  "lib/nutritionAiEstimate": typeof lib_nutritionAiEstimate;
  "lib/order": typeof lib_order;
  "lib/photoAddresses": typeof lib_photoAddresses;
  "lib/potReceiptsHttp": typeof lib_potReceiptsHttp;
  "lib/pots": typeof lib_pots;
  "lib/preparePhotoBytes": typeof lib_preparePhotoBytes;
  "lib/purgePage": typeof lib_purgePage;
  "lib/receiptAi": typeof lib_receiptAi;
  "lib/recipeAiExtract": typeof lib_recipeAiExtract;
  "lib/recipeFields": typeof lib_recipeFields;
  "lib/recipeParsing": typeof lib_recipeParsing;
  "lib/recipePhotoLimits": typeof lib_recipePhotoLimits;
  "lib/recipePhotosHttp": typeof lib_recipePhotosHttp;
  "lib/recipeShares": typeof lib_recipeShares;
  "lib/safeFetch": typeof lib_safeFetch;
  "lib/savedSplitPot": typeof lib_savedSplitPot;
  "lib/searchText": typeof lib_searchText;
  "lib/seed/apply": typeof lib_seed_apply;
  "lib/seed/localEnergyHours": typeof lib_seed_localEnergyHours;
  "lib/seed/retailerCatalog": typeof lib_seed_retailerCatalog;
  "lib/seed/sampleHousehold": typeof lib_seed_sampleHousehold;
  "lib/seed/sampleRun": typeof lib_seed_sampleRun;
  "lib/seed/tastingCatalog": typeof lib_seed_tastingCatalog;
  "lib/sessions": typeof lib_sessions;
  "lib/sharing": typeof lib_sharing;
  "lib/slugs": typeof lib_slugs;
  "lib/stableDigest": typeof lib_stableDigest;
  "lib/storedFiles": typeof lib_storedFiles;
  "lib/subtasks": typeof lib_subtasks;
  "lib/svix": typeof lib_svix;
  "lib/taskAssignee": typeof lib_taskAssignee;
  "lib/taskDueTime": typeof lib_taskDueTime;
  "lib/taskFields": typeof lib_taskFields;
  "lib/taskLists": typeof lib_taskLists;
  "lib/taskPeople": typeof lib_taskPeople;
  "lib/taskProviders/index": typeof lib_taskProviders_index;
  "lib/taskProviders/notion": typeof lib_taskProviders_notion;
  "lib/taskProviders/revoke": typeof lib_taskProviders_revoke;
  "lib/taskProviders/todoist": typeof lib_taskProviders_todoist;
  "lib/taskProviders/types": typeof lib_taskProviders_types;
  "lib/taskReminders": typeof lib_taskReminders;
  "lib/taskRepeat": typeof lib_taskRepeat;
  "lib/taskSections": typeof lib_taskSections;
  "lib/tastings": typeof lib_tastings;
  "lib/tvAuth": typeof lib_tvAuth;
  "lib/tvHttp": typeof lib_tvHttp;
  "lib/validators": typeof lib_validators;
  "lib/watchAccess": typeof lib_watchAccess;
  "lib/watchBarcodes": typeof lib_watchBarcodes;
  "lib/watchDevices": typeof lib_watchDevices;
  "lib/watchHttp": typeof lib_watchHttp;
  "lib/watchKeys": typeof lib_watchKeys;
  "lib/watchRateLimits": typeof lib_watchRateLimits;
  "lib/weekPlanAi": typeof lib_weekPlanAi;
  loyaltyCards: typeof loyaltyCards;
  maintenance: typeof maintenance;
  mealGroceries: typeof mealGroceries;
  mealIdeas: typeof mealIdeas;
  mealPlan: typeof mealPlan;
  mealPlanDrafts: typeof mealPlanDrafts;
  mealPreferences: typeof mealPreferences;
  migrations: typeof migrations;
  mortgages: typeof mortgages;
  netWorth: typeof netWorth;
  noteImages: typeof noteImages;
  notes: typeof notes;
  notifications: typeof notifications;
  photoAddressKeys: typeof photoAddressKeys;
  pots: typeof pots;
  recipeImport: typeof recipeImport;
  recipeNutrition: typeof recipeNutrition;
  recipePhotos: typeof recipePhotos;
  recipes: typeof recipes;
  recurringCosts: typeof recurringCosts;
  savingsGoals: typeof savingsGoals;
  search: typeof search;
  seed: typeof seed;
  splitScenarios: typeof splitScenarios;
  taskLists: typeof taskLists;
  taskSections: typeof taskSections;
  tasks: typeof tasks;
  tastings: typeof tastings;
  tv: typeof tv;
  tvAuth: typeof tvAuth;
  tvGrants: typeof tvGrants;
  users: typeof users;
  watch: typeof watch;
  watchChanges: typeof watchChanges;
  watchReads: typeof watchReads;
  widgets: typeof widgets;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
};
