// The shape of a finished record. Anything that fails this never reaches books.json.
const { z } = require('zod');

const BookSchema = z.object({
  title: z.string().min(1),
  product_url: z.string().url(),
  price_gbp: z.number().nonnegative(),
  price_text: z.string().min(1),
  availability_text: z.string().min(1),
  in_stock: z.boolean(),
  rating_text: z.string().min(1),
  description: z.string().nullable(),
  source_page: z.string().url(),
  fetched_at: z.string().min(1),
});

module.exports = { BookSchema };
