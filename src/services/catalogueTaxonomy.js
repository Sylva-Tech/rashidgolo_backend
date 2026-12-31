import Category from '../models/Category.js';
import Brand from '../models/Brand.js';
import Product from '../models/Product.js';
export const catalogueCategories = {
  "Barber Furniture": [
    "Barber Chairs",
    "Jumbo Seats",
    "Waiting Chairs",
    "Barber Stations"
  ],
  "Salon Furniture": [
    "Styling Chairs",
    "Styling Stations",
    "Reception Desks",
    "Stools",
    "Trolleys"
  ],
  "Wash Area": [
    "Shampoo and Backwash Units",
    "Wash Basins"
  ],
  "Mirrors and Lighting": [
    "LED Mirrors",
    "Styling Mirrors",
    "Ring Lights"
  ],
  "Electrical Equipment": [
    "Hood Dryers",
    "Hand Dryers",
    "Steamers",
    "Straighteners",
    "Curlers",
    "Sterilisers",
    "Towel Warmers"
  ],
  "Clippers and Barber Tools": [
    "Clippers",
    "Trimmers",
    "Shavers",
    "Guards",
    "Blades",
    "Scissors",
    "Combs",
    "Brushes",
    "Capes"
  ],
  "Spa and Massage": [
    "Massage Beds",
    "Facial Beds",
    "Facial Equipment",
    "Wax Heaters"
  ],
  "Nail Care Equipment": [
    "Manicure and Pedicure",
    "Pedicure Chairs",
    "Nail Tables",
    "Nail Lamps",
    "Nail Tools"
  ],
  "Hair Products": [
    "Shampoo",
    "Conditioner",
    "Treatments",
    "Hair Colour",
    "Styling Products"
  ],
  "Makeup & Cosmetics": [],
  "Salon Reception Furniture": [],
  "Skin and Spa Supplies": [
    "Massage Oils",
    "Scrubs",
    "Wax",
    "Disposables"
  ]
};
export const catalogueBrands = ["Wahl","Andis","BaByliss PRO","Oster","Moser","Kemei","VGR","Panasonic","GHD","Ceriotti","Takara Belmont","Unbranded"];
const slugify = value => value.toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export async function ensureCatalogueTaxonomy() {
  // Consolidate both historical nail category slugs into the storefront taxonomy.
  // Preserve category documents and old URLs, and migrate references before redirecting.
  const nailParent = await Category.findOneAndUpdate(
    {slug:'nail-care-equipment'},
    {$set:{name:'Nail Care Equipment',parent:null,published:true,redirectTo:null}},
    {upsert:true,new:true,setDefaultsOnInsert:true}
  );
  const manicure = await Category.findOneAndUpdate(
    {slug:'manicure-and-pedicure'},
    {$set:{name:'Manicure and Pedicure',parent:nailParent._id,published:true,redirectTo:null}},
    {upsert:true,new:true,setDefaultsOnInsert:true}
  );
  await Product.updateMany({category:manicure._id,subcategory:null},{$set:{category:nailParent._id,subcategory:manicure._id}});
  await Product.updateMany({category:manicure._id},{$set:{category:nailParent._id}});
  const oldNails = await Category.findOne({slug:'nails-manicure-and-pedicure'});
  if (oldNails && String(oldNails._id) !== String(manicure._id)) {
    await Category.updateMany({parent:oldNails._id},{$set:{parent:manicure._id}});
    await Product.updateMany({category:oldNails._id,subcategory:null},{$set:{category:nailParent._id,subcategory:manicure._id}});
    await Product.updateMany({category:oldNails._id},{$set:{category:nailParent._id}});
    await Product.updateMany({subcategory:oldNails._id},{$set:{category:nailParent._id,subcategory:manicure._id}});
    await Category.updateOne({_id:oldNails._id},{$set:{published:false,redirectTo:manicure._id,parent:null}});
  }
  let order = 0;
  for (const [name, children] of Object.entries(catalogueCategories)) {
    const slug = slugify(name);
    const parent = await Category.findOneAndUpdate({slug}, {$setOnInsert:{name,slug,parent:null,published:true,sortOrder:order++}}, {upsert:true,new:true,setDefaultsOnInsert:true});
    // The storefront taxonomy is authoritative. Repair historical placement before
    // validating it, keeping the existing document IDs and product assignments.
    if (parent.parent || parent.redirectTo || !parent.published) {
      await Category.updateOne({_id:parent._id},{$set:{parent:null,redirectTo:null,published:true}});
    }
    for (const child of children) {
      const childSlug = slugify(child);
      const existing = await Category.findOne({slug:childSlug});
      if (existing) {
        if (String(existing._id) === String(parent._id)) {
          throw new Error('Catalogue taxonomy contains a self-referencing slug: '+childSlug);
        }
        // Promote any descendants of a wrongly nested child to its intended parent,
        // so products never retain an inaccessible third-level category.
        const descendants = await Category.find({parent:existing._id}).select('_id');
        for (const descendant of descendants) {
          await Product.updateMany({subcategory:descendant._id},{$set:{category:parent._id,subcategory:existing._id}});
          await Product.updateMany({category:descendant._id},{$set:{category:parent._id,subcategory:existing._id}});
          await Category.updateOne({_id:descendant._id},{$set:{parent:parent._id}});
        }
        if (String(existing.parent) !== String(parent._id) || existing.redirectTo || !existing.published) {
          await Category.updateOne({_id:existing._id},{$set:{parent:parent._id,redirectTo:null,published:true}});
        }
        await Product.updateMany({subcategory:existing._id},{$set:{category:parent._id}});
        await Product.updateMany({category:existing._id},{$set:{category:parent._id,subcategory:existing._id}});
      } else {
        await Category.updateOne({slug:childSlug},{$setOnInsert:{name:child,slug:childSlug,parent:parent._id,published:true}},{upsert:true,setDefaultsOnInsert:true});
      }
    }
  }
  const legacy = {
    'barber-chairs-and-jumbo-seats':['barber-furniture','barber-chairs'],
    'salon-styling-chairs':['salon-furniture','styling-chairs'],
    'massage-beds-and-pedicure-chairs':['spa-and-massage','massage-beds'],
    'clippers-guards-and-barber-accessories':['clippers-and-barber-tools','clippers']
  };
  for (const [oldSlug,[parentSlug,childSlug]] of Object.entries(legacy)) {
    const [old,parent,child] = await Promise.all([Category.findOne({slug:oldSlug}),Category.findOne({slug:parentSlug}),Category.findOne({slug:childSlug})]);
    if (!old || !parent || !child) continue;
    await Product.updateMany({category:old._id},{$set:{category:parent._id,subcategory:child._id}});
    await Category.updateOne({_id:old._id},{$set:{published:false,redirectTo:parent._id}});
  }
  for (const child of await Category.find({parent:{$ne:null},redirectTo:null}).select('_id parent')) {
    await Product.updateMany({category:child._id},{$set:{category:child.parent,subcategory:child._id}});
  }
  for (const name of catalogueBrands) { const slug=slugify(name); await Brand.updateOne({slug},{$setOnInsert:{name,slug,active:false}},{upsert:true,setDefaultsOnInsert:true}); }
}
