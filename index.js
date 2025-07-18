
const express = require('express');
const cors = require('cors');
const app = express();
require('dotenv').config();
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const admin = require("firebase-admin");
const serviceAccount = require("./vaxin-website-firebase-adminsdk.json");

const port = process.env.PORT || 3000;

const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');


//Midddle ware
app.use(cors());
app.use(express.json());


//main route

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.2oafbzi.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;


const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});




admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});


const verifyFirBaseToken = async (req, res, next) => {
  const authHeader = req.headers?.authorization;
  console.log(authHeader)

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).send({ message: 'unauthorized access' })
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token)

    req.decoded = decoded;
    console.log('✅ Decoded Firebase Email:', req.decoded?.email);
    next();
  }
  catch (error) {
    console.error('❌ Firebase token verification failed:', error);
    return res.status(401).send({ message: 'unauthorized access' })
  }


}

// const verifyTokenEmail = (req, res, next) => {
//   if (req.query.email !== req.decoded.email) {
//     return res.status(403).send({ message: 'Forbidden access' });
//   }
//   next();
// }

const verifyAdmin = async (req, res, next) => {
  const email = req.decoded.email;
  console.log('🔍 Admin Check Email:', email);
  const quary = { email }
  const user = await usersCollection.findOne(quary);

  console.log('🔍 User From DB:', user);

  if (!user || user.role !== 'admin') {
    return res.status(403).send({ message: 'forbeden acess' })
  }
  next()
}

async function run() {
  try {

    await client.connect();

    const usersCollection = client.db('vaxinDB').collection('users');
    const medicineCollection = client.db('vaxinDB').collection('medicines');
    const cartCollection = client.db('vaxinDB').collection('cart');
    const orderCollection = client.db('vaxinDB').collection('order');
    const adCollection = client.db('vaxinDB').collection('ads');

    const verifyAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      console.log('🔍 Admin Check Email:', email);
      const quary = { email }
      const user = await usersCollection.findOne(quary);

      console.log('🔍 User From DB:', user);

      if (!user || user.role !== 'admin') {
        return res.status(403).send({ message: 'forbeden acess' })
      }
      next()
    }

    //  users
    app.post('/users', async (req, res) => {
      const email = req.body.email;
      const userExists = await usersCollection.findOne({ email });
      if (userExists) {
        return res.status(200).send({ message: 'User already exist', inserted: false })
      }
      const user = req.body;
      const result = await usersCollection.insertOne(user)
      res.send(result);
    })

    //gt a user's role
    app.get('/users/role/:email', async (req, res) => {
      const email = req.params.email;
      const result = await usersCollection.findOne({ email });
      if (!result) return res.status(404).send({ message: 'User Not Found' })
      res.send({ role: result?.role })
    })

    // add Medicine 
    app.post('/add-medicine', async (req, res) => {
      const medicine = req.body;
      const result = await medicineCollection.insertOne(medicine);

      res.send(result);

    })
    //get all medicine
    app.get('/medicines',  async (req, res) => {
      const result = await medicineCollection.find().toArray();
      res.send(result);
    })

    //Medicine single details
    app.get('/medicines/:id', async (req, res) => {
      const id = req.params.id;
      const quary = { _id: new ObjectId(id) };
      const result = await medicineCollection.findOne(quary);
      res.send(result);
    })

    //Cart data post
    app.post('/cart', async (req, res) => {
      const item = req.body;



      const exists = await cartCollection.findOne({ itemName: item.itemName, email: item.email });
      if (exists) return res.send({ message: "Already in cart" });

      const result = await cartCollection.insertOne(item);
      res.send(result);
    });

    //cart data get
    app.get("/cart/:email", verifyFirBaseToken, async (req, res) => {
      const paramEmail = req.params.email;
      const tokenEmail = req.decoded.email;

      if (paramEmail !== tokenEmail) {
        return res.status(403).send({ message: "Forbidden: Email mismatch" });
      }

      const result = await cartCollection.find({ email: paramEmail }).toArray();
      res.send(result);
    });


    //cart data delete
    app.delete("/cart/:id", async (req, res) => {
      const id = req.params.id;


      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid ID format" });
      }

      const query = { _id: new ObjectId(id) };
      console.log("Delete query:", query);

      try {
        const result = await cartCollection.deleteOne(query);

        if (result.deletedCount === 0) {
          return res.status(404).send({ message: "Item not found" });
        }

        res.send({ message: "Deleted successfully", result });
      } catch (err) {
        console.error("Delete error:", err);
        res.status(500).send({ message: "Server error", error: err.message });
      }
    });

    //create payment intent for order
    app.post('/client-payment-secret', async (req, res) => {
      const { quantity, medicineId } = req.body;

      const medicine = await cartCollection.findOne({ _id: new ObjectId(medicineId) });
      if (!medicine) return res.status('404').send({ message: 'Medicine not found' });

      const totalPrice = Math.round(quantity * medicine.price * 100);


      //stripe....
      try {
        const paymentIntent = await stripe.paymentIntents.create({
          amount: totalPrice,
          currency: 'usd',
          automatic_payment_methods: {
            enabled: true,
          },
        });

        res.send({ clientSecret: paymentIntent.client_secret });

      } catch (error) {
        console.error(" Stripe Error:", error);
        res.status(500).send({ message: error.message }); // 500, not 404
      }

    })
    // payment succe data on orderCollection save
    app.post('/order', async (req, res) => {
      const orderData = req.body;
      const result = await orderCollection.insertOne(orderData);
      res.send(result);
    })
    // get all user for admin
    app.get('/all-user', verifyFirBaseToken, verifyAdmin, async (req, res) => {


      const result = await usersCollection.find().toArray();
      res.send(result);
    })
    // set the user update  role 
    app.patch('/user/role/update/:email', verifyFirBaseToken, verifyAdmin, async (req, res) => {
      const email = req.params.email;
      const { role } = req.body;
      const filter = { email: email };
      const updateDoc = {
        $set: {
          role,
          status: 'verified'
        }
      }
      const result = await usersCollection.updateOne(filter, updateDoc);
      res.send(result)
    })


    //mange catagory admin
    app.patch('/category/:id',  async (req, res) => {
      const id = req.params.id;
      const { category, image } = req.body;
      const filter = { _id: new ObjectId(id) }
      const updatedDoc = {
        $set: {
          category,
          image,
          updatedAt: new Date()
        }
      }

      if (!category || !image) {
        return res.status(400).send({ message: "Category name and image are required" });
      }

      const result = await medicineCollection.updateOne(filter, updatedDoc);
      res.send(result)
    })
    //manage catagory medicine admin delete 
    app.delete('/category/:id', verifyFirBaseToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const result = await medicineCollection.deleteOne(filter);
      res.send(result)

    })
    // get all order payment data 
    app.get('/orders', verifyFirBaseToken, verifyAdmin, async (req, res) => {
      const result = await orderCollection.find().toArray();
      res.send(result)
    })
    // patch the payment status 
    app.patch('/order/payment-status/:id',  async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };

      const updatedDoc = {
        $set: {
          paymentStatus: "paid"
        }
      };
      const result = await orderCollection.updateOne(filter, updatedDoc);
      res.send(result);

    })
    //get a seller payment history
    app.get('/seller-orders/:email', async (req, res) => {
      const email = req.params.email;
      const orders = await orderCollection.find({ "seller.email": email }).toArray();
      res.send(orders);
    });

    //get a manage medicine for seller
    app.get('/medicines/seller/:email', verifyFirBaseToken, async (req, res) => {
      const email = req.params.email;
      const medicines = await medicineCollection.find({ "seller.email": email }).toArray();
      res.send(medicines);
    });

    // Update a medicine by ID
    app.patch('/medicines/:id', async (req, res) => {
      const id = req.params.id;
      const updatedData = req.body;
      const filter = { _id: new ObjectId(id) };
      const updateDoc = {
        $set: {
          ...updatedData,
          updatedAt: new Date()
        }
      };
      const result = await medicineCollection.updateOne(filter, updateDoc);
      res.send(result);


    })
    // delete the medicine in seller dashboard
    app.delete('/delete-medicine/:id', verifyFirBaseToken, async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const result = await medicineCollection.deleteOne(filter);
      res.send(result);
    })

    // post the ad data 
    app.post("/advertisements", verifyFirBaseToken, async (req, res) => {
      const { sellerEmail, image, description } = req.body;

      if (!sellerEmail || !image || !description) {
        return res.status(400).send({ message: 'Missing required fields' });
      }

      const newAd = {
        sellerEmail,
        image,
        description,
        status: 'pending',
        createdAt: new Date()
      };
      const result = await adCollection.insertOne(newAd);
      res.send(result);

    })
    // ads data get
    app.get("/advertisements/:email", async (req, res) => {
      const email = req.params.email;
      const result = await adCollection.find({ sellerEmail: email }).toArray();
      res.send(result)
    })

    //admin dashboard ads data get
    app.get('/advertisements', verifyFirBaseToken, verifyAdmin, async (req, res) => {
      const result = await adCollection.find().toArray();
      res.send(result);
    });

    // admin aprove the seller advertisement request
    app.patch('/advertisements/approve/:id', async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const updatedDoc = {
        $set: {
          status: 'approved'
        }
      };
      const result = await adCollection.updateOne(filter, updatedDoc);
      res.send(result);
    })
    //banner a add data get
    app.get('/approved-ads', async (req, res) => {
      const result = await adCollection
        .find({ status: 'approved' })
        .toArray();
      res.send(result);
    });

    //banner data delete in admin dashboard
    app.delete('/delete-advertisement/:id', async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const result = await adCollection.deleteOne(filter);
      res.send(result);
    })
    // user payment history get
    app.get('/orders/customer/:email', async (req, res) => {
      const email = req.params.email;
      const result = await orderCollection.find({ email }).toArray();
      res.send(result);
    })

    //seller request 
    app.patch('/users/seller-request/:email', async (req, res) => {
      const email = req.params.email;
      const filter = { email: email };
      const updateDoc = {
        $set: {
          status: 'requested'
        }
      };
      const result = await usersCollection.updateOne(filter, updateDoc);
      res.send(result);
    })

    //seles report for order get
    app.get('/sales', verifyFirBaseToken, verifyAdmin, async (req, res) => {
      const sales = await orderCollection.find().toArray();
      res.send(sales);
    });

    app.get('/sales-stats', async (req, res) => {

      const allOrders = await orderCollection.find().toArray();

      const paidTotal = allOrders
        .filter(order => order.paymentStatus === 'paid')
        .reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);

      const pendingTotal = allOrders
        .filter(order => order.paymentStatus === 'pending')
        .reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);

      const totalRevenue = paidTotal + pendingTotal;

      res.send({
        totalRevenue,
        paidTotal,
        pendingTotal,
      });

    });

    //home page show the uniq catagory 

    app.get('/categories', async (req, res) => {
      try {
        const categories = await medicineCollection.aggregate([
          {
            $group: {
              _id: "$category",
              count: { $sum: 1 },
              image: { $first: "$image" }
            }
          },
          { $limit: 6 }
        ]).toArray();


        const result = categories.map(cat => ({
          name: cat._id,
          count: cat.count,
          image: cat.image || "/images/default.png"
        }));

        res.send(result);
      } catch (err) {
        console.error("Error fetching categories:", err);
        res.status(500).send({ error: 'Failed to fetch categories' });
      }
    });
    // home catagory details page
    // server.js or routes file

    app.get('/medicines-by-category/:categoryName', async (req, res) => {
      const categoryName = req.params.categoryName;

      const medicines = await medicineCollection
        .find({ category: categoryName })
        .toArray();
      res.send(medicines);

    });

    //discount-products get

    app.get('/discount-products', async (req, res) => {

      const discounted = await medicineCollection
        .find({ discount: { $gt: 0 } })
        .toArray();
      res.send(discounted);

    });

    // user payment invoice get
    app.get('/order/:id', verifyFirBaseToken, async (req, res) => {

      const id = req.params.id;
      const order = await orderCollection.findOne({ _id: new ObjectId(id) });
      res.send(order);
    });





    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } finally {

    // await client.close();
  }
}
run().catch(console.dir);



// sample route
app.get('/', (req, res) => {
  res.send('Vaxin website in server!')
})

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})