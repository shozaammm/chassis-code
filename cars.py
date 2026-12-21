"""cars.py: the cars we cover, as (brand, Wikipedia article). Edit this list to add or drop cars.

DRAFT: premium cars picked for the Indian market. Whether each one is on sale in India
today is checked separately, with a source, in the buying table. Don't assume it here.
"""

CARS = [(brand, title) for brand, titles in {
    "BMW": ["BMW 3 Series (G20)", "BMW 5 Series (G60)", "BMW 7 Series (G70)", "BMW X1 (U11)",
            "BMW X3 (G45)", "BMW X5 (G05)", "BMW X6", "BMW X7", "BMW M2", "BMW M3", "BMW M4", "BMW M5",
            "BMW Z4 (G29)", "BMW XM", "BMW i4", "BMW iX"],
    "Mercedes-Benz": ["Mercedes-Benz C-Class (W206)", "Mercedes-Benz E-Class (W214)",
                      "Mercedes-Benz S-Class (W223)", "Mercedes-Benz GLA", "Mercedes-Benz GLC",
                      "Mercedes-Benz GLE", "Mercedes-Benz GLS", "Mercedes-Benz G-Class",
                      "Mercedes-Benz C-Class (W205)", "Mercedes-AMG GT", "Mercedes-Benz EQS"],
    "Audi": ["Audi A4", "Audi A6", "Audi Q3", "Audi Q5", "Audi Q7", "Audi Q8", "Audi e-tron GT"],
    "Porsche": ["Porsche 911 (992)", "Porsche 911 GT3", "Porsche 718", "Porsche Cayenne",
                "Porsche Macan", "Porsche Panamera", "Porsche Taycan"],
    "Land Rover": ["Land Rover Defender (L663)", "Range Rover (L460)", "Range Rover Sport",
                   "Range Rover Velar", "Range Rover Evoque", "Land Rover Discovery",
                   "Land Rover Discovery Sport"],
    "Jaguar": ["Jaguar F-Pace"],
    "Volvo": ["Volvo XC60", "Volvo XC90", "Volvo XC40", "Volvo EX30"],
    "Lexus": ["Lexus ES", "Lexus NX", "Lexus LX", "Lexus LM"],
    "Mini": ["Mini Countryman"],
    "Lamborghini": ["Lamborghini Urus", "Lamborghini Huracán", "Lamborghini Temerario",
                    "Lamborghini Revuelto"],
    "Ferrari": ["Ferrari 296", "Ferrari Roma", "Ferrari Purosangue", "Ferrari 12Cilindri"],
    "Aston Martin": ["Aston Martin Vantage (2018)", "Aston Martin DB12", "Aston Martin DBX"],
    "McLaren": ["McLaren Artura", "McLaren 720S"],
    "Maserati": ["Maserati MC20", "Maserati Grecale"],
    "Bentley": ["Bentley Continental GT", "Bentley Bentayga"],
    "Rolls-Royce": ["Rolls-Royce Cullinan", "Rolls-Royce Ghost", "Rolls-Royce Spectre"],
    "Volkswagen": ["Volkswagen Golf Mk8"],
    "Škoda": ["Škoda Octavia"],
    "Toyota": ["Toyota Alphard", "Toyota Land Cruiser"],
    "Ford": ["Ford Mustang"],
    "Tesla": ["Tesla Model Y"],
    "BYD": ["BYD Seal", "BYD Sealion 7"],
    "Kia": ["Kia EV6", "Kia EV9"],
    "Hyundai": ["Hyundai Ioniq 5"],
    "Jeep": ["Jeep Wrangler", "Jeep Grand Cherokee"],
    "MG": ["MG Cyberster"],
}.items() for title in titles]
